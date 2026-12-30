# Testing Guide - BadBot Support

This guide helps you verify that the CockroachDB setup is working correctly.

## Prerequisites

1. CockroachDB instance running (local or cloud)
2. Discord bot token
3. Node.js and Yarn installed

## Setup

### 1. Environment Configuration

```bash
# Copy environment template
cp .env.example .env

# Edit .env file with your credentials:
# - TOKEN=your_discord_bot_token
# - DATABASE_URL=postgresql://user:pass@host:26257/database
# OR individual DB settings:
# - DB_HOST=localhost
# - DB_PORT=26257
# - DB_USER=root
# - DB_PASSWORD=
# - DB_NAME=badbot_supports
```

### 2. Run Setup Script

```bash
# Make setup script executable
chmod +x scripts/setup.js

# Run setup
node scripts/setup.js
```

This will:
- Check environment variables
- Run database migrations
- Create necessary tables

## Testing Checklist

### ✅ Database Connection

1. **Start the bot:**
   ```bash
   yarn start
   ```

2. **Check console output for:**
   - "Connected to CockroachDB" ✓
   - "Database migrations completed" ✓
   - No connection errors ✓

### ✅ Core Functionality Tests

#### 1. Support Message Tracking

**Test:** Send a message in a support channel
**Expected:** 
- Message is logged in `support_messages` table
- Timeout is set for 10 minutes
- Record has correct `role_id`, `support_id`, and `created_at`

**Verify:**
```sql
-- Connect to CockroachDB and run:
SELECT * FROM support_messages ORDER BY created_at DESC LIMIT 5;
```

#### 2. Support Active Tracking

**Test:** Use button interaction in support channel
**Expected:**
- Record created in `support_active` table
- Reason is properly stored
- Timeout is reset

**Verify:**
```sql
SELECT * FROM support_active ORDER BY created_at DESC LIMIT 5;
```

#### 3. Report Generation

**Test:** Run the report command
```
report @user 7
```

**Expected:**
- Messages report shows correct count
- Active time report shows correct duration
- Date ranges are accurate

#### 4. Staff Command

**Test:** Run the staff command
```
staff
```

**Expected:**
- Lists all support staff
- Shows online status correctly
- Groups by role

#### 5. Setup Command

**Test:** Run the setup command
```
setup
```

**Expected:**
- Creates interactive buttons
- Buttons respond correctly
- Modal forms work

### ✅ Scheduler Tests

#### Weekly Reports (Manual Test)

```javascript
// Temporary test in scheduler.js - add at bottom:
// Uncomment to test immediately:
// generateAndSendReports({
//   startTime: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
//   endTime: new Date(),
//   reportType: 'weekly',
//   days: 7
// });
```

#### Monthly Reports (Manual Test)

```javascript
// Similar test for monthly:
// generateAndSendReports({
//   startTime: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
//   endTime: new Date(),
//   reportType: 'monthly',
//   days: 30
// });
```

## Data Validation

### Compare Data Structure

**CockroachDB record:**
```sql
{
  "id": "uuid-here",
  "role_id": "123456789",
  "support_id": "987654321",
  "reason": "Test reason",
  "created_at": "2024-01-01T00:00:00Z",
  "timestamp": "2024-01-01T00:00:00Z"  // Aliased for compatibility
}
```

### Verify Field Mapping

The system automatically maps:
- `roleId` ↔ `role_id`
- `supportId` ↔ `support_id`  
- `timestamp` ↔ `created_at`

## Performance Testing

### Query Performance

```sql
-- Test indexed queries
EXPLAIN SELECT * FROM support_messages 
WHERE support_id = '123' 
AND created_at BETWEEN '2024-01-01' AND '2024-01-31';

-- Should show index usage
```

### Load Testing

1. Generate multiple support messages rapidly
2. Monitor response times
3. Check database connection pool

## Troubleshooting

### Common Issues

1. **"Cannot connect to database"**
   - Check DATABASE_URL or DB_* variables in .env
   - Verify CockroachDB is running
   - Check firewall/network settings

2. **"Table does not exist"**
   - Run: `yarn db:migrate`
   - Check migration status: `SELECT * FROM knex_migrations;`

3. **"Field timestamp not found"**
   - Models should alias `created_at` as `timestamp`
   - Check model files in `database/models/`

4. **Reports showing wrong data**
   - Verify timezone settings (Asia/Riyadh)
   - Check date range calculations
   - Ensure `array_agg` is working properly

### Rollback Plan

If issues occur:

```bash
# Rollback database
yarn db:rollback

# Switch back to MongoDB
# Edit events/ready.js to use mongoose connection
# Restart bot
```

## Monitoring

Monitor these metrics:
- Database connection pool usage
- Query response times
- Error logs for failed queries
- Memory usage

## Success Criteria

The setup is successful when:
- [ ] All commands work without errors
- [ ] Data is correctly stored and retrieved
- [ ] Reports match expected format and data
- [ ] Good query performance
- [ ] Schedulers run successfully
- [ ] All tests pass

## Support

If you encounter issues:
1. Check error logs
2. Verify environment configuration
3. Test database connection separately
4. Review this testing guide