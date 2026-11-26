/**
 * CodeCollab — One-Time User Password Reset Script
 *
 * Safety guarantees:
 * - Uses existing MongoDB configuration and native bcrypt package.
 * - Verifies connected database is strictly "test" AND host ends with ".mongodb.net".
 * - Aborts immediately if not running in an interactive TTY terminal.
 * - Finds existing user by normalized email (default: anurag.tes@example.com).
 * - Prompts for new password twice with terminal masking (hidden input).
 * - Enforces minimum password length of 6 characters.
 * - Generates bcrypt hash with cost factor 10.
 * - Updates ONLY the existing user's passwordHash field with { timestamps: false } so updatedAt is preserved.
 * - Validates update with bcrypt.compare() before reporting success.
 * - Never prints passwords, hashes, or credentials.
 * - Closes MongoDB connection cleanly in a finally block upon exit.
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const connectDB = require('../config/db');
const User = require('../models/User');

/**
 * Prompts user for hidden input in an interactive terminal without echoing characters.
 * Throws an error if terminal is not interactive (TTY).
 * @param {string} promptText
 * @returns {Promise<string>}
 */
function askHiddenPassword(promptText) {
  if (!process.stdin.isTTY) {
    throw new Error('This script must be run interactively in a TTY terminal. Non-interactive execution is not allowed.');
  }

  return new Promise((resolve) => {
    process.stdout.write(promptText);
    let password = '';

    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');

    const onData = (ch) => {
      // Enter or Ctrl+D
      if (ch === '\r' || ch === '\n' || ch === '\u0004') {
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.stdin.removeListener('data', onData);
        process.stdout.write('\n');
        resolve(password);
      } else if (ch === '\u0003') {
        // Ctrl+C
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.stdout.write('\n');
        process.exit(130);
      } else if (ch === '\b' || ch === '\x7f' || ch.charCodeAt(0) === 8 || ch.charCodeAt(0) === 127) {
        // Backspace
        if (password.length > 0) {
          password = password.slice(0, -1);
        }
      } else {
        password += ch;
      }
    };

    process.stdin.on('data', onData);
  });
}

const runReset = async () => {
  console.log('================================================================');
  console.log('         CodeCollab — User Password Reset Utility               ');
  console.log('================================================================');

  // Abort if not running in an interactive terminal
  if (!process.stdin.isTTY) {
    console.error('[ABORT] This script must be run interactively in a TTY terminal. Non-interactive execution is not allowed.');
    process.exitCode = 1;
    return;
  }

  const TARGET_EMAIL = (process.argv[2] || 'anurag.tes@example.com').toLowerCase().trim();

  try {
    // 1. Connect to MongoDB Atlas
    await connectDB();

    // 2. Strict Database & Host Verification: Must be "test" on a ".mongodb.net" host
    const currentDbName = mongoose.connection.name;
    const currentHost = mongoose.connection.host || '';

    if (currentDbName !== 'test' || !currentHost.endsWith('.mongodb.net')) {
      console.error(
        `[ABORT] Safety check failed. Expected database "test" on a host ending with ".mongodb.net", ` +
        `but connected to database "${currentDbName}" on host "${currentHost}". Aborting for safety.`
      );
      process.exitCode = 1;
      return;
    }
    console.log(`[VERIFY] Database verification passed: connected to "${currentDbName}" on "${currentHost}".`);

    // 3. Locate existing user by normalized email
    const user = await User.findOne({ email: TARGET_EMAIL });
    if (!user) {
      console.error(`[ABORT] User with email "${TARGET_EMAIL}" was not found in database "${currentDbName}". Aborting.`);
      process.exitCode = 1;
      return;
    }

    console.log(`[USER IDENTIFIED] Found target account:`);
    console.log(`  - User ID: ${user._id}`);
    console.log(`  - Name:    ${user.name}`);
    console.log(`  - Email:   ${user.email}`);

    // 4. Prompt for new password twice (masked)
    console.log('\nPlease enter the new password for this account:');
    const newPassword = await askHiddenPassword('  New Password (min 6 chars): ');
    
    if (!newPassword || newPassword.length < 6) {
      console.error('\n[ABORT] Password must be at least 6 characters long. Aborting.');
      process.exitCode = 1;
      return;
    }

    const confirmPassword = await askHiddenPassword('  Confirm New Password:       ');
    if (newPassword !== confirmPassword) {
      console.error('\n[ABORT] Passwords do not match. Aborting.');
      process.exitCode = 1;
      return;
    }

    // 5. Generate new bcrypt hash
    console.log('\n[PROCESSING] Generating bcrypt hash (salt rounds: 10)...');
    const newHash = await bcrypt.hash(newPassword, 10);

    // 6. Update ONLY the existing user's passwordHash without touching updatedAt
    const updateResult = await User.updateOne(
      { _id: user._id },
      { $set: { passwordHash: newHash } },
      { timestamps: false }
    );

    if (updateResult.matchedCount !== 1 || updateResult.modifiedCount !== 1) {
      console.error('[ABORT] Failed to update passwordHash. Matched documents: ' + updateResult.matchedCount);
      process.exitCode = 1;
      return;
    }
    console.log('[UPDATED] Updated user passwordHash field in MongoDB.');

    // 7. Verify updated password with bcrypt.compare()
    const updatedUser = await User.findById(user._id);
    const verified = await bcrypt.compare(newPassword, updatedUser.passwordHash);
    if (!verified) {
      console.error('[ABORT] Verification failed: bcrypt.compare() did not match after update.');
      process.exitCode = 1;
      return;
    }

    console.log('[VERIFIED] Password verification confirmed with bcrypt.compare().');
    console.log('================================================================');
    console.log(`[SUCCESS] Password successfully updated for ${user.email}.`);
    console.log('You can now log in using the new password.');
    console.log('================================================================');
  } catch (error) {
    console.error('[FATAL ERROR] Password reset failed:', error.message);
    process.exitCode = 1;
  } finally {
    try {
      await mongoose.disconnect();
      console.log('[Database] MongoDB connection closed cleanly.');
    } catch (e) {}
  }
};

if (require.main === module) {
  runReset();
}

module.exports = runReset;
