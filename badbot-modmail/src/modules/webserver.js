const Eris = require("eris");
const SSE = require("express-sse");
const express = require("express");
const cookieParser = require("cookie-parser");
const mime = require("mime");
const fs = require("fs");
const https = require("https");
const path = require("path");
const knex = require("../knex");
const config = require("../config");
const oauth2 = require("../oauth2");
const threads = require("../data/threads");
const attachments = require("../data/attachments");
const constants = require("../utils/constants");

const THREAD_ID = /^[0-9a-f-]+$/;
const ID = /^\d+$/;

/**
 * @param {express.Response} res
 */
function notfound(res) {
  res.status(404);
  res.json({ message: "404: Resource Not Found" });
}

/**
 * @param {express.Response} res
 */
function privateThread(res) {
  res.status(401);
  res.json({ message: "401: Private Thread" });
}

/**
 * @param {String} id
 * @param {String} desiredFilename
 */
function getAttachment(id, desiredFilename) {
  if (!ID.test(id))
    return;
  if (desiredFilename.match(/^[0-9a-z._-]+$/i) === null)
    return;

  const attachmentPath = attachments.getPath(id);
  if (!fs.existsSync(attachmentPath))
    return;

  const filenameParts = desiredFilename.split(".");
  const ext = (filenameParts.length > 1 ? filenameParts[filenameParts.length - 1] : "bin");
  return [mime.getType(ext), fs.readFileSync(attachmentPath)];
}

/**
 * @param {express.Request} req
 */
async function viewPrivateThreads(req) {
  const user = await oauth2.getAuthUser(req.cookies.token);
  return oauth2.isDashAdmin(user);
}

/**
 * @param {Eris.CommandClient} bot
 * @param {SSE} sse
 */
module.exports = (bot, sse) => {
  const app = express();

  app.use(cookieParser());

  app.get("/attachments/:id/:name", async (req, res) => {
    let [mime, attachment] = getAttachment(req.params.id, req.params.name) || [];

    if (!attachment)
      return notfound(res);

    res.set("Content-Type", `${mime}`);
    res.send(attachment);
  });

  if (config.dashAuthRoles || config.dashAuthUsers) {
    app.get(config.redirectPath, oauth2.login);
    app.use(oauth2.checkAuth);
  }

  app.use(express.static(path.join(__dirname, "../dashboard/")));
  app.use((req, res, next) => {
    res.set("Access-Control-Allow-Origin", "*");
    next();
  });

  // NOTE express-sse doesn't seem to know that res.flush() doesn't exist without having a compression module
  app.use((req, res, next) => {
    res.flush = () => undefined;
    next();
  });

  app.get("/threads", async (req, res) => {
    /**
     * @type {{ [s: string]: any; }}
     */
    let { limit: lim, page, user, sort_by, reverse } = req.query;
    let limit = parseInt(lim) || 50;

    if (limit < 1) limit = 1;
    if (limit > 100) limit = 100;

    page = parseInt(page) || 0;
    reverse = reverse != null;

    let q = knex("threads");

    // Send necessary threads only

    const viewAll = await viewPrivateThreads(req);

    if (!viewAll) {
      q.where("isPrivate", 0);
      q.where("status", constants.THREAD_STATUS.CLOSED);
    }

    if (user)
      q.where("user_id", user);
    else
      q.select("*");

    let total = (await q.clone().count())[0]["count(*)"];
    let offset = page * limit;

    if (sort_by)
      q.orderBy(sort_by, reverse ? "asc" : "desc");

    q.orderBy("created_at", reverse ? "desc" : "asc");

    res.json({
      total: total,
      includePrivate: viewAll,
      threads: await q.limit(limit).offset(offset)
    });
  });
  app.get("/threads/:id", async (req, res) => {
    let thread = await knex("threads").where("id", req.params.id).first();
    if (!thread)
      return notfound(res);

    if (thread.isPrivate) {
      const viewAll = await viewPrivateThreads(req);

      if (!viewAll) {
        return privateThread(res);
      }
    }

    res.json(thread);
  });
  app.get("/users", async (req, res) => {
    let users = await knex("threads").select("user_id", "user_name")
      .groupBy("user_id").orderBy("created_at", "desc");
    res.json(users.map(u => ({ id: u.user_id, name: u.user_name })));
  });
  app.get("/logs/:id", async (req, res) => {
    const threadId = req.params.id.replace(/\.html$/, ''); // Remove .html if present
    if (threadId.match(THREAD_ID) === null)
      return notfound(res);

    const thread = await threads.findById(threadId);
    if (!thread)
      return notfound(res);

    if (thread.isPrivate) {
      const viewAll = await viewPrivateThreads(req);

      if (!viewAll) {
        return privateThread(res);
      }
    }

    // Try to serve static HTML file first
    // Use config.logDir if available, otherwise use default path
    let logDir;
    if (config.logDir) {
      logDir = path.isAbsolute(config.logDir)
        ? config.logDir
        : path.resolve(process.cwd(), config.logDir);
    } else {
      logDir = path.join(process.cwd(), "logs");
    }

    const logFilePath = path.join(logDir, `${threadId}.html`);
    if (fs.existsSync(logFilePath)) {
      res.set("Content-Type", "text/html");
      return res.sendFile(path.resolve(logFilePath));
    }

    // Fallback: Always generate HTML file if it doesn't exist (for old threads)
    const logs = await thread.getThreadMessages();

    if (req.headers.accept && req.headers.accept.includes('application/json')) {
      return res.json(logs);
    }

    // Generate HTML file on-the-fly for old threads
    try {
      // Get avatar URLs for all users + bot for System messages
      const userIds = new Set();
      logs.forEach(log => {
        if (log.user_id) userIds.add(log.user_id);
      });
      // Add bot user ID for System messages
      if (bot.user && bot.user.id) {
        userIds.add(bot.user.id);
      }

      const avatarMap = new Map();
      for (const userId of userIds) {
        try {
          const user = bot.users.get(userId) || await bot.getRESTUser(userId).catch(() => null);
          if (user) {
            // Get avatar URL - user.avatarURL is a getter that returns the full URL
            const avatarURL = user.avatarURL || user.avatar ?
              (user.avatar ? `https://cdn.discordapp.com/avatars/${userId}/${user.avatar}.${user.avatar.startsWith('a_') ? 'gif' : 'png'}?size=256` : null) : null;
            if (avatarURL) {
              avatarMap.set(userId, avatarURL);
            } else {
              // Default Discord avatar
              avatarMap.set(userId, `https://cdn.discordapp.com/embed/avatars/${parseInt(userId) % 5}.png`);
            }
          } else {
            // Default Discord avatar if user not found
            avatarMap.set(userId, `https://cdn.discordapp.com/embed/avatars/${parseInt(userId) % 5}.png`);
          }
        } catch (e) {
          console.error(`[WEBSERVER] Error fetching avatar for user ${userId}:`, e);
          avatarMap.set(userId, `https://cdn.discordapp.com/embed/avatars/${parseInt(userId) % 5}.png`);
        }
      }

      const html = thread.generateLogHtml(logs, avatarMap);
      res.set("Content-Type", "text/html");
      res.send(html);
    } catch (error) {
      console.error(`[WEBSERVER] Error generating log page:`, error);
      // Fallback to old generateLogPage
      const html = generateLogPage(thread, logs, bot);
      res.send(html);
    }
  });
  app.get("/avatars/:id", async (req, res) => {
    const user = bot.users.get(req.params.id) || await bot.getRESTUser(req.params.id).catch(
      /** @param {import('eris').DiscordRESTError | import('eris').DiscordHTTPError} e */
      (e) => {
        if (e.code === 404 || e.code === 10013) {
          res.status(400).send("<pre>400 Bad Request</pre>");
        } else {
          process.emit("unhandledRejection", e);
          res.status(500).send(`<pre>500 Server Error: ${e}</pre>`);
        }
        return null;
      });
    if (!user) return;

    res.set("Cache-Control", "max-age=3600").redirect(user.avatarURL);
  });

  app.get("/stream", sse.init);

  // Only start the server if port is set and > 0
  if (config.port && config.port > 0) {
    if (config.https) {
      const httpsServer = https.createServer({
        key: fs.readFileSync(config.https.privateKey, "utf8"),
        cert: fs.readFileSync(config.https.certificate, "utf8"),
        ca: fs.readFileSync(config.https.ca, "utf8")
      }, app);

      httpsServer.listen(config.port, "0.0.0.0", () => {
        console.log(`[WEBSERVER] HTTPS server listening on port ${config.port}`);
      });
    } else {
      app.listen(config.port, "0.0.0.0", () => {
        console.log(`[WEBSERVER] HTTP server listening on port ${config.port}`);
      });
    }
  } else {
    console.log("[WEBSERVER] Port is 0 or not set. Web server disabled.");
  }
};

/**
 * Escape HTML to prevent XSS attacks
 * @param {String} str - String to escape
 * @returns {String} Escaped string
 */
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generate a beautiful HTML page for thread logs
 * @param {Object} thread - Thread object
 * @param {Array} logs - Thread messages
 * @param {Object} botInstance - Bot instance
 * @returns {String} HTML page
 */
function generateLogPage(thread, logs, botInstance) {
  const bot = botInstance || require("../bot");
  const messagesHtml = logs.map(log => {
    const timestamp = log.created_at ? new Date(log.created_at).toLocaleString('en-US') : '';
    const type = log.message_type;

    // Determine author name based on message type
    let author = escapeHtml(log.user_name || '');
    if (!author) {
      switch (type) {
        case 1: // SYSTEM
          author = 'System';
          // Use bot user ID for System messages
          if (bot.user && bot.user.id) {
            log.user_id = bot.user.id;
          }
          break;
        case 6: // COMMAND
          author = 'Command';
          break;
        default:
          author = 'Unknown';
      }
    }

    // Convert Discord markdown to HTML
    function parseDiscordMarkdown(text) {
      if (!text) return '';
      // Remove any stray HTML tags that might have been saved in the message
      let cleanText = text.replace(/<\/?div[^>]*>/gi, '').replace(/<\/?[a-z][^>]*>/gi, '');
      let temp = cleanText;

      // Markdown links: [text](url) - must be done first before escaping
      const linkPlaceholders = [];
      temp = temp.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (match, linkText, url) => {
        const placeholder = `__LINK_PLACEHOLDER_${linkPlaceholders.length}__`;
        // Handle Discord's link format - can be full URL or relative
        let href = url.trim();
        if (!href.startsWith('http://') && !href.startsWith('https://') && !href.startsWith('/')) {
          href = `https://${href}`;
        }
        linkPlaceholders.push(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(linkText)}</a>`);
        return placeholder;
      });

      // Escape everything
      temp = escapeHtml(temp);

      // Restore links
      linkPlaceholders.forEach((link, index) => {
        temp = temp.replace(`__LINK_PLACEHOLDER_${index}__`, link);
      });

      let result = temp;

      // URLs (plain URLs, not in markdown links)
      const urlRegex = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;
      result = result.replace(urlRegex, (url, offset, string) => {
        // Ensure string is actually a string
        if (typeof string !== 'string') {
          const href = url.startsWith('http') ? url : `https://${url}`;
          return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`;
        }
        // Check if this URL is already inside an <a> tag
        const before = string.substring(0, offset);
        const after = string.substring(offset);
        const lastOpenTag = before.lastIndexOf('<a');
        const lastCloseTag = before.lastIndexOf('</a>');
        if (lastOpenTag > lastCloseTag) {
          // We're inside an <a> tag, don't convert
          return url;
        }
        const href = url.startsWith('http') ? url : `https://${url}`;
        return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`;
      });

      // Bold: **text** or __text__
      result = result.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      result = result.replace(/__([^_]+)__/g, '<strong>$1</strong>');

      // Italic: *text* or _text_ (but not if it's part of bold or inside code)
      result = result.replace(/(?<![\*`])\*(?![\*`])([^*`]+)\*(?![\*`])/g, '<em>$1</em>');
      result = result.replace(/(?<![_`])_(?![_`])([^_`]+)_(?![_`])/g, '<em>$1</em>');

      // Strikethrough: ~~text~~
      result = result.replace(/~~([^~]+)~~/g, '<del>$1</del>');

      // Inline code: `text`
      result = result.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');

      // Code block: ```language\ncode\n```
      result = result.replace(/```(\w+)?\n([\s\S]*?)```/g, '<pre><code class="code-block">$2</code></pre>');

      // New lines - must be last
      // New lines - must be last, and handle both \n and \r\n
      result = result.replace(/\r\n/g, '<br>').replace(/\n/g, '<br>').replace(/\r/g, '<br>');

      return result;
    }

    // Convert URLs to hyperlinks (simpler version for non-markdown text)
    function linkify(text) {
      if (!text) return '';
      // Match URLs (http, https, www)
      const urlRegex = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;
      return text.replace(urlRegex, (url) => {
        const href = url.startsWith('http') ? url : `https://${url}`;
        return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`;
      });
    }

    // Process attachments - convert image URLs to <img> tags
    function processAttachments(text) {
      if (!text) return '';
      // Pattern: **Attachment:** filename (size)KB\nurl
      const attachmentRegex = /\*\*Attachment:\*\*\s*([^\n]+)\s*\(([^)]+)\)\s*\n\s*(https?:\/\/[^\s]+)/gi;
      let processed = text;
      let match;

      while ((match = attachmentRegex.exec(text)) !== null) {
        const filename = match[1].trim();
        const size = match[2].trim();
        const url = match[3].trim();

        // Check if it's an image by extension
        const imageExtensions = /\.(jpg|jpeg|png|gif|webp|bmp|svg)(\?.*)?$/i;
        if (imageExtensions.test(url) || imageExtensions.test(filename)) {
          // Replace with image tag
          processed = processed.replace(match[0], `<div class="attachment-container"><img class="attachment-image" src="${escapeHtml(url)}" alt="${escapeHtml(filename)}" loading="lazy" onerror="this.onerror=null; this.parentElement.innerHTML='<a href=\\'${escapeHtml(url)}\\' target=\\'_blank\\'>${escapeHtml(filename)} (${size})</a>'"><div class="attachment-info"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(filename)} (${size})</a></div></div>`);
        } else {
          // Keep as link for non-images
          processed = processed.replace(match[0], `<div class="attachment-container"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="attachment-link">📎 ${escapeHtml(filename)} (${size})</a></div>`);
        }
      }

      return processed;
    }

    // Check if message has embed tag
    const hadEmbedTag = (log.body || '').includes('<embed>');
    let rawContent = (log.body || '').replace(/<embed>/g, '').trim();
    let content = escapeHtml(rawContent);
    let embedHtml = '';

    if (hadEmbedTag) {
      // Parse embed content - embeds are saved as plain text with fields like **Field:** value
      const lines = rawContent.split('\n').filter(l => l.trim());
      let embedParts = {
        content: '',
        author: '',
        title: '',
        description: '',
        fields: [],
        footer: ''
      };

      // Simple parsing: collect all non-field lines as description, fields separately
      let descriptionLines = [];
      let foundFields = false;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        // Check for field pattern: **Field:** value
        if (/^\*\*([^*]+):\*\*\s*(.+)$/.test(line)) {
          const match = line.match(/^\*\*([^*]+):\*\*\s*(.+)$/);
          if (match) {
            foundFields = true;
            // Save description before fields
            if (descriptionLines.length > 0 && embedParts.description === '') {
              embedParts.description = descriptionLines.join('\n');
            }
            embedParts.fields.push({
              name: match[1].trim(),
              value: match[2].trim()
            });
          }
        } else {
          // Regular text line
          if (foundFields) {
            // After fields, this is footer
            embedParts.footer = line;
          } else {
            // Before fields, add to description
            descriptionLines.push(line);
          }
        }
      }

      // Save description if we have lines and no fields were found
      if (descriptionLines.length > 0 && embedParts.description === '') {
        embedParts.description = descriptionLines.join('\n');
      }

      // Build embed HTML with Discord markdown parsing
      let embedContent = '';
      if (embedParts.title) {
        embedContent += `<div class="embed-title">${parseDiscordMarkdown(embedParts.title)}</div>`;
      }
      if (embedParts.description) {
        embedContent += `<div class="embed-description">${parseDiscordMarkdown(embedParts.description)}</div>`;
      }
      if (embedParts.fields.length > 0) {
        embedContent += '<div class="embed-fields">';
        embedParts.fields.forEach(field => {
          embedContent += `<div class="embed-field">
            <div class="embed-field-name">${parseDiscordMarkdown(field.name)}</div>
            <div class="embed-field-value">${parseDiscordMarkdown(field.value)}</div>
          </div>`;
        });
        embedContent += '</div>';
      }
      if (embedParts.footer) {
        embedContent += `<div class="embed-footer">${parseDiscordMarkdown(embedParts.footer)}</div>`;
      }

      embedHtml = `
        <div class="discord-embed">
          <div class="discord-embed-left-border"></div>
          <div class="discord-embed-content">
            <div class="discord-embed-inner">
              ${embedContent || '<div class="embed-description">(Empty embed)</div>'}
            </div>
          </div>
        </div>
      `;
      content = '';
    } else {
      // Regular message - process attachments first (before escaping), then escape and linkify remaining URLs
      let processedContent = processAttachments(rawContent);
      // Escape HTML but preserve the HTML we just added for attachments
      // Split by attachment containers, escape text parts, then rejoin
      const parts = processedContent.split(/(<div class="attachment-container">[\s\S]*?<\/div>)/);
      processedContent = parts.map(part => {
        if (part.trim().startsWith('<div class="attachment-container">')) {
          return part; // Keep attachment HTML as-is
        }
        // Parse Discord markdown (includes escaping, linkify, and newlines)
        // Make sure to preserve newlines in the text parts - even empty parts need to be processed
        return parseDiscordMarkdown(part);
      }).join('');
      content = processedContent;
    }

    let messageClass = 'message';
    let authorClass = 'author';

    switch (type) {
      case 1: // SYSTEM
        messageClass += ' system';
        authorClass += ' system';
        break;
      case 2: // CHAT (messages from staff in thread channel)
        messageClass += ' chat';
        authorClass += ' staff';
        break;
      case 3: // FROM_USER (messages from user via DM)
        messageClass += ' from-user';
        authorClass += ' user';
        break;
      case 4: // TO_USER (replies sent to user)
        messageClass += ' to-user';
        authorClass += ' staff';
        break;
      case 5: // LEGACY
        // Legacy messages - treat as user messages if they have user_id matching thread user_id
        if (log.user_id === thread.user_id) {
          messageClass += ' from-user';
          authorClass += ' user';
        } else {
          messageClass += ' chat';
          authorClass += ' staff';
        }
        break;
      case 6: // COMMAND
        messageClass += ' command';
        authorClass += ' command';
        break;
      default:
        // Unknown type - try to determine based on user_id
        if (log.user_id === thread.user_id) {
          messageClass += ' from-user';
          authorClass += ' user';
        } else {
          messageClass += ' chat';
        }
        break;
    }

    return `
      <div class="${messageClass}">
        <div class="message-header">
          <span class="${authorClass}">${author}</span>
          <span class="timestamp">${timestamp}</span>
        </div>
        ${embedHtml || `<div class="message-content">${content}</div>`}
      </div>
    `;
  }).join('');

  return `
<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Conversation Log - ${escapeHtml(thread.user_name || 'Unknown')}</title>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }

        body {
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
            background: linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%);
            min-height: 100vh;
            padding: 20px;
            direction: ltr;
        }

        .container {
            max-width: 800px;
            margin: 0 auto;
            background: #1e1e2e;
            border-radius: 15px;
            box-shadow: 0 20px 40px rgba(0,0,0,0.5);
            overflow: hidden;
            border: 1px solid #2d2d44;
        }

        .header {
            background: linear-gradient(135deg, #2d3748 0%, #1a202c 100%);
            color: #e2e8f0;
            padding: 20px;
            text-align: center;
            border-bottom: 2px solid #4a5568;
        }

        .header h1 {
            font-size: 24px;
            margin-bottom: 10px;
            color: #ffffff;
        }

        .header .user-info {
            font-size: 14px;
            opacity: 0.85;
            color: #cbd5e0;
        }

        .messages {
            padding: 20px;
            max-height: 600px;
            overflow-y: auto;
            background: #1e1e2e;
        }

        .messages::-webkit-scrollbar {
            width: 8px;
        }

        .messages::-webkit-scrollbar-track {
            background: #1a1a2e;
        }

        .messages::-webkit-scrollbar-thumb {
            background: #4a5568;
            border-radius: 4px;
        }

        .messages::-webkit-scrollbar-thumb:hover {
            background: #5a6578;
        }

        .message {
            margin-bottom: 15px;
            padding: 12px;
            border-radius: 10px;
            border-left: 4px solid #4a5568;
            background: #252538;
        }

        .message-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 8px;
        }

        .author {
            font-weight: bold;
            font-size: 14px;
        }

        .author.user {
            color: #63b3ed;
        }

        .author.staff {
            color: #68d391;
        }

        .author.system {
            color: #f6ad55;
        }

        .author.command {
            color: #b794f4;
        }

        .timestamp {
            font-size: 12px;
            color: #a0aec0;
            direction: ltr;
        }

        .message-content {
            font-size: 14px;
            line-height: 1.4;
            color: #e2e8f0;
            white-space: normal;
        }

        .message-content br {
            display: block;
            content: "";
            margin: 0;
            line-height: 1.4;
        }

        .message-content a,
        .discord-embed a {
            color: #00aff4;
            text-decoration: none;
        }

        .message-content a:hover,
        .discord-embed a:hover {
            text-decoration: underline;
        }

        .from-user {
            background: #1e3a5f;
            border-left-color: #63b3ed;
        }

        .to-user {
            background: #1e3d2e;
            border-left-color: #68d391;
        }

        .chat {
            background: #3d2e1e;
            border-left-color: #f6ad55;
        }

        .system {
            background: #3d1e2e;
            border-left-color: #fc8181;
            font-style: italic;
        }

        .command {
            background: #2e1e3d;
            border-left-color: #b794f4;
            font-family: monospace;
            font-size: 13px;
        }

        .discord-embed {
            display: flex;
            margin-top: 8px;
            border-radius: 4px;
            overflow: hidden;
            background: #2f3136;
            border: 1px solid rgba(255, 255, 255, 0.06);
        }

        .discord-embed-left-border {
            width: 4px;
            background: #5865f2;
            flex-shrink: 0;
        }

        .discord-embed-content {
            flex: 1;
            padding: 8px 16px 16px 12px;
            min-width: 0;
        }

        .discord-embed-inner {
            color: #dcddde;
            font-size: 14px;
            line-height: 1.375;
        }

        .discord-embed-description {
            color: #dcddde;
            word-wrap: break-word;
            margin-top: 8px;
        }

        .embed-content {
            color: #dcddde;
            margin-bottom: 8px;
        }

        .embed-fields {
            margin-top: 8px;
        }

        .embed-field {
            margin-top: 8px;
        }

        .embed-field-name {
            color: #ffffff;
            font-weight: 600;
            font-size: 14px;
            margin-bottom: 4px;
        }

        .embed-field-value {
            color: #dcddde;
            font-size: 14px;
            line-height: 1.375rem;
        }

        .embed-title {
            color: #ffffff;
            font-weight: 600;
            font-size: 16px;
            margin-bottom: 8px;
        }

        .embed-footer {
            color: #72767d;
            font-size: 12px;
            margin-top: 8px;
        }

        .discord-embed-description strong {
            font-weight: 600;
            color: #ffffff;
        }

        .attachment-container {
            margin-top: 8px;
            margin-bottom: 8px;
        }

        .attachment-image {
            max-width: 100%;
            max-height: 400px;
            border-radius: 4px;
            cursor: pointer;
            display: block;
            margin-bottom: 4px;
        }

        .attachment-image:hover {
            opacity: 0.9;
        }

        .attachment-info {
            font-size: 12px;
            color: #72767d;
        }

        .attachment-info a {
            color: #00aff4;
            text-decoration: none;
        }

        .attachment-info a:hover {
            text-decoration: underline;
        }

        .attachment-link {
            color: #00aff4;
            text-decoration: none;
            display: inline-block;
            padding: 4px 8px;
            background: #2f3136;
            border-radius: 4px;
            font-size: 14px;
        }

        .attachment-link:hover {
            background: #36393f;
            text-decoration: underline;
        }

        .footer {
            background: #1a1a2e;
            padding: 15px;
            text-align: center;
            color: #a0aec0;
            font-size: 12px;
            border-top: 1px solid #2d2d44;
        }

        @media (max-width: 600px) {
            body {
                padding: 10px;
            }

            .container {
                margin: 0;
            }

            .messages {
                padding: 15px;
            }
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>📋 Conversation Log</h1>
            <div class="user-info">
                User: ${thread.user_name} (${thread.user_id})
            </div>
        </div>

        <div class="messages">
            ${messagesHtml}
        </div>

        <div class="footer">
            Generated by Modmail Bot | ${new Date().toLocaleString('en-US')}
        </div>
    </div>
</body>
</html>`;
}

