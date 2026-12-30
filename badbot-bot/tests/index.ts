// Entry point for `npm test`. node:test registers and runs everything each import declares, and sets
// a non-zero exit code if anything fails. Run from dist/, because @ayanaware/logger resolves its base
// path from package.json main and refuses any caller outside it.
import './shard_watchdog.test';
import './shard_batch.test';
import './shard_cooldown.test';
import './start_window.test';
import './session_start_limit.test';
import './identify_budget.test';
import './invalid_session.test';
import './scan_transfers.test';
import './credits_amount.test';
import './expired_actions.test';

import './brand.test';
