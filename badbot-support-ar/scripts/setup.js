#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

console.log('🚀 BadBot Support Setup Script\n');

// Check if .env file exists
const envPath = path.join(__dirname, '..', '.env');
const envExamplePath = path.join(__dirname, '..', '.env.example');

if (!fs.existsSync(envPath)) {
  console.log('📋 Creating .env file from .env.example...');
  fs.copyFileSync(envExamplePath, envPath);
  console.log('✅ .env file created. Please edit it with your credentials.\n');
  console.log('Required environment variables:');
  console.log('  - TOKEN: Your Discord bot token');
  console.log('  - DATABASE_URL: Your CockroachDB connection string');
  console.log('    OR');
  console.log('  - DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME\n');
} else {
  console.log('✅ .env file already exists\n');
}

// Check for required environment variables
require('dotenv').config();

const requiredVars = ['TOKEN'];
const dbVars = ['DATABASE_URL'];
const altDbVars = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_NAME'];

const missingVars = [];
requiredVars.forEach(varName => {
  if (!process.env[varName]) {
    missingVars.push(varName);
  }
});

// Check database configuration
const hasDbUrl = !!process.env.DATABASE_URL;
const hasAltDb = altDbVars.every(v => process.env[v]);

if (!hasDbUrl && !hasAltDb) {
  missingVars.push('Database configuration (DATABASE_URL or individual DB_* variables)');
}

if (missingVars.length > 0) {
  console.log('⚠️  Missing required environment variables:');
  missingVars.forEach(v => console.log(`   - ${v}`));
  console.log('\nPlease edit your .env file and run this script again.');
  process.exit(1);
}

console.log('✅ All required environment variables are set\n');

// Run database migrations
console.log('🗄️  Running database migrations...');
try {
  execSync('yarn db:migrate', { stdio: 'inherit' });
  console.log('✅ Database migrations completed\n');
} catch (error) {
  console.error('❌ Failed to run migrations:', error.message);
  console.log('\nPlease ensure your database is running and accessible.');
  process.exit(1);
}

// Display next steps
console.log('🎉 Setup complete!\n');
console.log('Next steps:');
console.log('1. Start the bot: yarn start');
console.log('2. Invite the bot to your Discord server');
console.log('3. Configure the bot using the setup command\n');

console.log('📝 Notes:');
console.log('- The database is now ready with empty tables');
console.log('- Support tracking will start recording when bot is active');
console.log('- Reports will be generated based on new data collected\n');

console.log('For more information, check the TESTING.md file.');