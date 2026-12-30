const config = require("../config");
const https = require("https");
const fs = require("fs");
const path = require("path");

// Lightweight fetch wrapper using native https to avoid adding dependencies.
function postJson(url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const u = new URL(url);
    const opts = {
      hostname: u.hostname,
      path: u.pathname + u.search,
      method: "POST",
      port: u.port || 443,
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(data),
        ...headers
      }
    };

    const req = https.request(opts, (res) => {
      let chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const body = Buffer.concat(chunks).toString();
        try {
          const parsed = JSON.parse(body);
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            const err = new Error(`HTTP ${res.statusCode}: ${body}`);
            err.status = res.statusCode;
            err.body = parsed;
            reject(err);
          }
        } catch (e) {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(body);
          } else {
            const err = new Error(`HTTP ${res.statusCode}: ${body}`);
            err.status = res.statusCode;
            err.body = body;
            reject(err);
          }
        }
      });
    });

    req.on("error", (err) => reject(err));
    req.write(data);
    req.end();
  });
}

function postMultipart(url, multipartBuffer, headers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const opts = {
      hostname: u.hostname,
      path: u.pathname + u.search,
      method: "POST",
      port: u.port || 443,
      headers: {
        "Content-Length": multipartBuffer.length,
        ...headers
      }
    };

    const req = https.request(opts, (res) => {
      let chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const body = Buffer.concat(chunks).toString();
        try {
          const parsed = JSON.parse(body);
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            const err = new Error(`HTTP ${res.statusCode}: ${body}`);
            err.status = res.statusCode;
            err.body = parsed;
            reject(err);
          }
        } catch (e) {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(body);
          } else {
            const err = new Error(`HTTP ${res.statusCode}: ${body}`);
            err.status = res.statusCode;
            err.body = body;
            reject(err);
          }
        }
      });
    });

    req.on("error", (err) => reject(err));
    req.write(multipartBuffer);
    req.end();
  });
}

/**
 * Send a Components V2 message to a channel using the Discord REST API.
 * - Ensures `components_v2: true` is included
 * - Uses bot token from config.token
 *
 * @param {String} channelId
 * @param {Object} payload - message payload (content, components, embeds, etc.)
 */
async function sendComponentsV2Message(channelId, payload = {}, extraFiles = []) {
  if (!config.token) throw new Error("Bot token not configured (config.token)");

  const url = `https://discord.com/api/v10/channels/${channelId}/messages`;

  // Validate components presence
  if (!payload || !Array.isArray(payload.components) || payload.components.length === 0) {
    throw new Error("Payload must include a non-empty 'components' array for Components V2 messages.");
  }

  // If root-level components are not a Container (type 17), wrap them inside one.
  // Components v2 requires interactive content to live inside a container.
  let componentsWrapped = payload.components;
  const hasContainer = payload.components.some(c => c && c.type === 17);
  if (!hasContainer) {
    componentsWrapped = [
      {
        type: 17,
        components: payload.components
      }
    ];
  }

  // Build final body: remove any components_v2 flag and legacy fields (embeds/content)
  const { components_v2, embeds, content, ...payloadWithoutLegacy } = payload;
  const body = Object.assign({}, payloadWithoutLegacy, { flags: 32768, components: componentsWrapped });

  // Detect attachment:// references in the payload (e.g., "attachment://BadBotLogo.png")
  const payloadStr = JSON.stringify(body);
  const attachRegex = /attachment:\/\/([^"'\s\\}]+)/g;
  const filesNeeded = [];
  let m;
  while ((m = attachRegex.exec(payloadStr)) !== null) {
    filesNeeded.push(m[1]);
  }

  const headers = {
    Authorization: `Bot ${config.token}`
  };

  // If no files to attach and no extraFiles provided, send JSON
  if (!filesNeeded.length && (!Array.isArray(extraFiles) || extraFiles.length === 0)) {
    headers["Content-Type"] = "application/json";
    try {
      return await postJson(url, body, headers);
    } catch (err) {
      // Log detailed REST error including response body for debugging
      try {
        console.error("[componentsV2] Discord REST error:", {
          channelId,
          status: err.status || "unknown",
          body: err.body || err.message || err
        });
      } catch (logErr) {
        console.error("[componentsV2] Failed to log REST error:", logErr);
      }
      throw err;
    }
  }

  // Build multipart form-data when files are required (either via attachment:// or extraFiles)
  // Locate files on disk. Search common locations relative to project root.
  const files = [];
  for (const filename of filesNeeded) {
    const possiblePaths = [
      path.resolve(__dirname, "..", "..", "assets", filename),
      path.resolve(__dirname, "..", "..", filename),
      path.resolve(__dirname, "..", filename),
      path.resolve(__dirname, filename)
    ];
    let found = null;
    for (const p of possiblePaths) {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) {
        found = p;
        break;
      }
    }
    if (!found) {
      const err = new Error(`Attachment file not found: ${filename}. Searched: ${possiblePaths.join(", ")}`);
      console.error("[componentsV2] " + err.message);
      throw err;
    }
    const fileBuffer = fs.readFileSync(found);
    files.push({ name: filename, buffer: fileBuffer, contentType: getContentTypeByName(filename) });
  }

  // Include any extraFiles passed directly (name, buffer, contentType)
  if (Array.isArray(extraFiles) && extraFiles.length) {
    for (const ef of extraFiles) {
      if (!ef || !ef.name || !ef.buffer) continue;
      const contentType = ef.contentType || getContentTypeByName(ef.name) || "application/octet-stream";
      files.push({ name: ef.name, buffer: Buffer.isBuffer(ef.buffer) ? ef.buffer : Buffer.from(ef.buffer), contentType });
    }
  }

  // Build multipart body: payload_json + files[i]
  const boundary = "----DiscordBoundary" + Math.random().toString(16).slice(2);
  const parts = [];

  // payload_json part
  parts.push(Buffer.from(`--${boundary}\r\n`));
  parts.push(Buffer.from(`Content-Disposition: form-data; name="payload_json"\r\n\r\n`));
  parts.push(Buffer.from(JSON.stringify(body)));
  parts.push(Buffer.from("\r\n"));

  // files parts
  files.forEach((f, idx) => {
    parts.push(Buffer.from(`--${boundary}\r\n`));
    parts.push(Buffer.from(`Content-Disposition: form-data; name="files[${idx}]"; filename="${f.name}"\r\n`));
    parts.push(Buffer.from(`Content-Type: ${f.contentType}\r\n\r\n`));
    parts.push(f.buffer);
    parts.push(Buffer.from("\r\n"));
  });

  parts.push(Buffer.from(`--${boundary}--\r\n`));
  const multipartBuffer = Buffer.concat(parts);

  headers["Content-Type"] = `multipart/form-data; boundary=${boundary}`;

  try {
    return await postMultipart(url, multipartBuffer, headers);
  } catch (err) {
    try {
      console.error("[componentsV2] Discord REST error (multipart):", {
        channelId,
        status: err.status || "unknown",
        body: err.body || err.message || err
      });
    } catch (logErr) {
      console.error("[componentsV2] Failed to log multipart REST error:", logErr);
    }
    throw err;
  }
}

function getContentTypeByName(name) {
  const ext = path.extname(name).toLowerCase();
  switch (ext) {
    case ".png": return "image/png";
    case ".jpg":
    case ".jpeg": return "image/jpeg";
    case ".gif": return "image/gif";
    case ".webp": return "image/webp";
    default: return "application/octet-stream";
  }
}

module.exports = {
  sendComponentsV2Message
};

