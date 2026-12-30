import configs from "../../configs";
import { Logger } from "../../base/logger";
import { prisma } from "../../base/prisma";
import { redis } from "../../base/redis";
import { describeCreditsApiSettings, parseCreditsApiSettings } from "../../_utils/creditsApiConfig";
import { invalidateUserEverywhere } from "../../_utils/userCache";
import { createCreditsApiRouter, creditsApiErrorHandler } from "./router";

const logger = Logger.get("CreditsApi");
const settings = parseCreditsApiSettings(configs.creditsApi);

// Unset is the normal state of a deployment that does not use the API. Disabled while any of its
// variables is set means a value was rejected, and that must be loud.
if (!settings.enabled && Object.values(configs.creditsApi).some((value) => value?.trim())) {
  logger.error(describeCreditsApiSettings(settings));
} else {
  logger.info(describeCreditsApiSettings(settings));
}

export { creditsApiErrorHandler };

export default createCreditsApiRouter(settings, {
  prisma,
  redis,
  invalidateUser: invalidateUserEverywhere,
  now: Date.now,
});
