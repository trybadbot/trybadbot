const fs = require("fs");
const path = require("path");

const projectRoot = path.resolve(__dirname, "..");
const localDbDir = path.join(projectRoot, "local_data", "db");
const localLogsDir = path.join(projectRoot, "logs", "local");

function ensure(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    console.log(`[LOCAL_SETUP] Created directory: ${dir}`);
  } else {
    console.log(`[LOCAL_SETUP] Directory exists: ${dir}`);
  }
}

ensure(localDbDir);
ensure(localLogsDir);

// Touch a placeholder DB file (sqlite) to ensure tooling can open it (no schema applied).
const sqlitePath = path.join(localDbDir, "data.sqlite");
if (!fs.existsSync(sqlitePath)) {
  fs.writeFileSync(sqlitePath, "");
  console.log(`[LOCAL_SETUP] Created placeholder sqlite file: ${sqlitePath}`);
} else {
  console.log(`[LOCAL_SETUP] Sqlite file exists: ${sqlitePath}`);
}

console.log("[LOCAL_SETUP] Local development folders prepared. Edit env.local to configure local env vars.");


