# Troubleshooting Guide

Common issues and solutions for the BadBot Support migration to CockroachDB.

## 🚀 Quick Start Checklist

```bash
# 1. Setup (first time only)
yarn setup

# 2. Validate everything works
yarn knex migrate:status

# 3. Start the bot
yarn start
```

## ❌ Common Issues

### 1. Database Connection Failed

**Error:**
```
❌ Database connection failed: connection refused
```

**Solutions:**

**A. Check Environment Variables**
```bash
# Verify .env file exists and has correct values
cat .env

# Should have either:
DATABASE_URL=postgresql://user:pass@host:26257/database
# OR
DB_HOST=localhost
DB_PORT=26257
DB_USER=root
DB_PASSWORD=
DB_NAME=badbot_supports
```

**B. Check CockroachDB Status**
```bash
# For local CockroachDB
cockroach sql --insecure --execute="SELECT 1;"

# For CockroachDB Cloud - check connection string
```

**C. Network/Firewall Issues**
- Ensure port 26257 is open
- Check if running in Docker/container
- Verify SSL settings match your database

### 2. Table Does Not Exist

**Error:**
```
❌ relation "support_active" does not exist
```

**Solutions:**
```bash
# Run migrations
yarn db:migrate

# Check what migrations exist
yarn knex migrate:status

# If still failing, check database permissions
```

### 3. Migration Issues

**Error:**
```
❌ Migration failed: permission denied
```

**Solutions:**

**A. Check Database Permissions**
```sql
-- Connect to CockroachDB and verify:
SHOW GRANTS ON DATABASE your_database_name;
-- Should show CREATE privileges for your user
```

**B. Manual Migration Check**
```bash
# See what migrations would run
yarn knex migrate:list

# Run specific migration
yarn knex migrate:up
```

### 4. Field/Column Errors

**Error:**
```
❌ column "timestamp" does not exist
```

**Cause:** This shouldn't happen with our compatibility layer, but if it does:

**Solutions:**
```bash
# Check if our alias is working
yarn knex migrate:status

# If validation fails, check model files:
# database/models/supportActive.js should have:
# 'created_at as timestamp'
```

### 5. Bot Crashes on Discord Commands

**Error:**
```
❌ Cannot read property 'config' of undefined
```

**Cause:** Old references to `client.config`

**Solution:**
```bash
# Search for any missed references
grep -r "client\.config" --exclude-dir=node_modules .

# All files should use: require('../config.json')
```

### 6. Reports Show No Data

**Issue:** Reports command returns empty even with activity

**Debugging Steps:**

**A. Check Raw Data**
```sql
-- Connect to your database
SELECT COUNT(*) FROM support_active;
SELECT COUNT(*) FROM support_messages;

-- Check recent data
SELECT * FROM support_active ORDER BY created_at DESC LIMIT 5;
```

**B. Check Date Ranges**
```javascript
// In reports command, verify date logic
console.log('Start:', startTime);
console.log('End:', endTime);
```

**C. Timezone Issues**
```sql
-- Check if timezone conversion is working
SELECT created_at, created_at AT TIME ZONE 'Asia/Riyadh' FROM support_active LIMIT 1;
```

## 🔧 Diagnostic Commands

### Database Health Check
```bash
yarn knex migrate:status
```
Runs comprehensive tests of all database operations.

### Manual Database Queries
```bash
# Connect to your database
cockroach sql --url="your-connection-string"

# Or for local insecure:
cockroach sql --insecure

# Useful queries:
SELECT * FROM knex_migrations;
SELECT COUNT(*) FROM support_active;
SELECT * FROM support_active ORDER BY created_at DESC LIMIT 5;
```

### Environment Check
```bash
# Check if all required env vars are set
node -e "
require('dotenv').config();
console.log('TOKEN:', process.env.TOKEN ? 'Set' : 'Missing');
console.log('DATABASE_URL:', process.env.DATABASE_URL ? 'Set' : 'Missing');
console.log('DB_HOST:', process.env.DB_HOST || 'Not set');
"
```

### Bot Logs
```bash
# Check logs when starting bot
yarn start

# Look for:
# ✅ Connected to CockroachDB
# ✅ Database migrations completed
# ✅ Bot ready message
```

## 🆘 Emergency Rollback

If you need to go back to MongoDB temporarily:

### Option 1: Rollback Database Only
```bash
# Rollback to previous migration
yarn db:rollback

# Revert to MongoDB connection
# Edit events/ready.js and replace CockroachDB connection with:
# await mongoose.connect(process.env.MONGODB_URL)
```

### Option 2: Git Rollback
```bash
# If you committed changes
git log --oneline  # Find commit before migration
git revert <commit-hash>
```

## 📊 Performance Issues

### Slow Queries
```sql
-- Check for missing indexes
EXPLAIN SELECT * FROM support_active WHERE support_id = 'test';
-- Should show "index scan" not "full scan"

-- Add indexes if needed
CREATE INDEX IF NOT EXISTS idx_support_active_support_id ON support_active(support_id);
```

### Memory Usage
```bash
# Monitor Node.js memory
node --expose-gc --inspect index.js

# Check database connections
# Our connection pool is limited to max 10 connections
```

## 🔍 Getting Help

### Check Status
1. Run `yarn knex migrate:status` first
2. Check console logs when bot starts
3. Test basic Discord commands (ping, setup)

### Useful Debug Info
When reporting issues, include:
```bash
# Environment info
node --version
yarn --version

# Database info
yarn knex migrate:status 2>&1 | head -20

# Recent logs
yarn start 2>&1 | head -20
```

### Contact Points
- Check TESTING.md for detailed testing procedures
- Review migration files in database/migrations/
- Check model files in database/models/

## ✅ Success Indicators

When everything is working correctly:

```bash
✅ yarn knex migrate:status lists the migrations as completed
✅ yarn start shows "Connected to CockroachDB"
✅ Discord commands respond normally
✅ Reports generate data (after some activity)
```

The migration maintains 100% compatibility - if something doesn't work the same as before, it's a configuration issue, not a code issue.