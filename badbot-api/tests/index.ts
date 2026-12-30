// Entry point for `npm test`. node:test registers and runs everything each import declares, and sets
// a non-zero exit code if anything fails. Run from dist/, because @ayanaware/logger resolves its base
// path from package.json main and refuses any caller outside it.
import "./creditsApiConfig.test";
import "./creditsApiFlow.test";
import "./creditsApiRateLimit.test";
import "./creditsApiValidation.test";
import "./creditsLedger.test";
import "./creditsUserProvisioning.test";
import "./logRedaction.test";
import "./primeInvite.test";
import "./releasedGuild.test";
import "./subscriptionGate.test";
