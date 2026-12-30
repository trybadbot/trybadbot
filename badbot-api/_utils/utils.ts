import fs from "fs";
import { join } from "path";
import { Logger } from "../base/logger";

const logger = Logger.get('Utils');

let debugEnabled = false;

/** This function will only console.log if debug mode is enabled first. */
export function logForDebugging(...data: any[]) {
  if (!debugEnabled) return;

  logger.debug(data.map(d => typeof d === 'object' ? JSON.stringify(d) : d).join(' '));
}

/** This function is used to enable/disable extra logs when necessary */
export function toggleDebugMode() {
  debugEnabled = !debugEnabled;
}

/** This allows us to convert the string to base 64 string */
export function convertToBase64(text: string) {
  return Buffer.from(text).toString("base64");
}

/** This is used to send a message through Telegram */
export function sendTelegram(text: string | string[], channel: number = -457840523) {
  if (typeof text === "string") text = [text];

  logger.info(`[TELEGRAM] Channel: ${channel}\n${text.join("\n")}`);
}

/** This is used to load all the route files and reload them when necessary. */
export function loadAllRoutes() {
  const routes = fs.readdirSync("./routes/", { withFileTypes: true });

  // A route that fails to import leaves its Router entry missing, which used to mean every request
  // to it hung silently — so import failures must be loud, and callers can await full registration.
  return Promise.all(routes.flatMap(route => {
    if(route.isDirectory())  return fs.readdirSync(`./routes/${route.name}`, { withFileTypes: true }).map(r => `${route.name}/${r.name}`);
    return route.name
  }).filter(path => !path.startsWith(".")).map((path) => {
    path = path.replace(".ts", ".js");
    const fullpath = join(__dirname, `../routes/${path}`);
    delete require.cache[fullpath];
    return import(fullpath).catch((err: any) => {
      logger.error(`Failed to load route module ${path}: ${err?.stack || err?.message || err}`);
    });
  }));
}

export function generate(length: number) {
  let text = "";
  const numbers = "123456789";
  for (let i = 0; i < length; i++) {
    const sup = Math.floor(Math.random() * numbers.length);
    text += i > 0 && sup === i ? "0" : numbers.charAt(sup);
  }
  return text;
}

export function randomId(len = 30, pattern = 'aA0') {
  let possibilities = {
    lowerCased: 'abcdefghijklmnopqrstuvwxyz',
    capitals: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    numbers: '0123456789',
    special: '~!@#$%^&()_+-={}[];\','
  };
  let chars = '';
  pattern.split('').forEach((a) => {
    if (!isNaN(parseInt(a))) {
      chars += possibilities.numbers;
    } else if (/[a-z]/.test(a)) {
      chars += possibilities.lowerCased;
    } else if (/[A-Z]/.test(a)) {
      chars += possibilities.capitals;
    } else {
      chars += possibilities.special;
    }
  });

  let result = '';
  for (let i = 0; i < len; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }

  return result;
}

export const SAR_Countries = ["SA", "OM", "AE", "QA", "KW", "BH"];

export async function retryPrismaOperation<T>(
  operation: () => Promise<T>,
  maxRetries: number = 3,
  baseDelay: number = 100
): Promise<T> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error: any) {
      const isRetryableError = 
        error?.code === 'P2034' ||
        error?.message?.includes('write conflict') ||
        error?.message?.includes('deadlock');

      if (!isRetryableError) {
        logger.error(`[RETRY] Attempt ${attempt + 1}/${maxRetries + 1} failed due to non-retryable error. Not retrying. Error: ${error}`);
        throw error;
      } else if (attempt === maxRetries) {
        logger.error(`[RETRY] Attempt ${attempt + 1}/${maxRetries + 1} failed. Max retries reached. Error: ${error}`);
        throw error;
      }

      const delay = baseDelay * Math.pow(2, attempt) + Math.random() * 100;
      logger.warn(`[RETRY] Attempt ${attempt + 1}/${maxRetries + 1} failed, retrying in ${Math.round(delay)}ms. Error: ${error}`);

      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  // This should never be reached, but TypeScript requires it
  const unreachableError = new Error("Prisma operation failed after all retries, but no error was captured.");
  logger.error(`[RETRY] Unexpected state: operation failed but no error was captured. Error: ${unreachableError}`);
  throw unreachableError;
}

// Re-exported so existing callers keep their import path. It lives in _utils/httpErrors alongside the
// status mapping that consumes it, which stays loadable without configs or a database client.
export { isDatabaseUnreachable } from "./httpErrors";
