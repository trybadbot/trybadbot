import fetch from "node-fetch";
// @ts-ignore
import { createCanvas, loadImage } from "canvas";
// @ts-ignore
import { fillTextWithTwemoji } from "@miq4d/canvas-with-discord-content";
import { Logger } from "../base/logger";

const logger = Logger.get("CardCanvas");

// Rank/profile cards are rendered inside a Discord interaction follow-up, so every third-party
// asset (probot.media, Discord CDN, jsdelivr) gets a hard ceiling instead of the unbounded waits
// these routes used to do — and the whole render shares one wall-clock budget so per-step ceilings
// can never stack past what the bot is willing to wait for.
export const RENDER_BUDGET_MS = 10000;
export const REMOTE_IMAGE_TIMEOUT_MS = 3000;
export const TEXT_RENDER_TIMEOUT_MS = 2500;
// Postgres (Prisma has no query timeout) and Redis (Cluster's offline queue ignores commandTimeout)
// can both block forever. They run before any image work, so an unbounded one hangs the whole
// request with nothing logged — the render budget has to cover them too.
export const DATASTORE_TIMEOUT_MS = 2500;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_REDIRECTS = 3;

export function createBudget(totalMs: number = RENDER_BUDGET_MS) {
  const deadline = Date.now() + totalMs;
  const remaining = () => Math.max(0, deadline - Date.now());
  return { remaining, slice: (max: number) => Math.min(max, remaining()) };
}

// Imported (not just re-exported) because drawTextSafe below uses it locally; `export ... from`
// alone would not bind the name in this module's scope.
import { withTimeout } from "./withTimeout";
export { StepTimeoutError, withTimeout } from "./withTimeout";

/**
 * Correlates an API log line with the bot's (`rid`) and reports how long the request sat in the
 * middleware chain before the handler ran (`queue`) — the one gap step timings cannot see.
 */
export function requestContext(req: any) {
  const rid = String(req?.headers?.["x-request-id"] || "-");
  const startedAt = req?.startedAt;
  // /rank has the guild in its path; /profile is keyed on the user alone and receives it as a query
  // param purely so its logs can be filtered by guild too.
  const guild = req?.params?.guild_id || req?.query?.guild;
  return `rid=${rid} guild=${guild || "-"} queue=${typeof startedAt === "number" ? Date.now() - startedAt : -1}ms`;
}

/** Millisecond step timings for one render, so a slow card names the step that was slow. */
export function createTimer() {
  const start = process.hrtime.bigint();
  let last = start;
  const steps: string[] = [];
  const sinceLast = () => {
    const now = process.hrtime.bigint();
    const ms = Math.round(Number(now - last) / 1e6);
    last = now;
    return ms;
  };
  return {
    mark(label: string) {
      steps.push(`${label}=${sinceLast()}ms`);
    },
    totalMs() {
      return Math.round(Number(process.hrtime.bigint() - start) / 1e6);
    },
    report() {
      return `${steps.join(" ")} total=${this.totalMs()}ms`;
    },
  };
}

/**
 * canvas' own loadImage(url) has no timeout and no size cap, so a stalled CDN socket pins the
 * request open forever. Fetch the bytes under an AbortController, then decode locally.
 */
export async function loadRemoteImage(url: string, timeoutMs: number = REMOTE_IMAGE_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal as any,
      headers: { "User-Agent": "BadBot-Cards" },
      size: MAX_IMAGE_BYTES,
      redirect: "follow",
      follow: MAX_REDIRECTS,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bytes = await res.buffer();
    if (!bytes.length) throw new Error("empty body");
    return await loadImage(bytes);
  } finally {
    clearTimeout(timer);
  }
}

export async function loadRemoteImageOrNull(url: string, timeoutMs: number = REMOTE_IMAGE_TIMEOUT_MS) {
  try {
    return await loadRemoteImage(url, timeoutMs);
  } catch (err: any) {
    logger.warn(`[cards] remote image skipped url=${url} reason=${err?.message || err}`);
    return null;
  }
}

const localAssets = new Map<string, Promise<any>>();

/** Card frames/masks are the same handful of files on every request — decode them once per worker. */
export function loadLocalImage(path: string) {
  let pending = localAssets.get(path);
  if (!pending) {
    pending = loadImage(path).catch((err: any) => {
      localAssets.delete(path);
      throw err;
    });
    localAssets.set(path, pending);
  }
  return pending;
}


/**
 * fillTextWithTwemoji downloads one image per emoji and its loader wraps that download in a promise
 * with no reject path — a single 404 or slow CDN leaves it pending forever and takes the request
 * with it. Render onto a detached layer so the result is all-or-nothing: either the finished layer
 * composites, or we fall back to plain text without half-drawn glyphs.
 */
export async function drawTextSafe(
  ctx: any,
  text: unknown,
  x: number,
  y: number,
  timeoutMs: number = TEXT_RENDER_TIMEOUT_MS,
) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return;

  const layer = createCanvas(ctx.canvas.width, ctx.canvas.height);
  const layerCtx: any = layer.getContext("2d");
  layerCtx.font = ctx.font;
  layerCtx.fillStyle = ctx.fillStyle;
  layerCtx.strokeStyle = ctx.strokeStyle;
  layerCtx.textAlign = ctx.textAlign;
  layerCtx.textBaseline = ctx.textBaseline;

  try {
    await withTimeout(fillTextWithTwemoji(layerCtx, clean, x, y), timeoutMs, "emoji text render");
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(layer, 0, 0);
    ctx.restore();
  } catch (err: any) {
    logger.warn(`[cards] emoji text render failed, drawing plain text: ${err?.message || err}`);
    ctx.fillText(clean, x, y);
  }
}
