/**
 * CodeCollab — WorkspaceMember Recovery Migration Script
 *
 * Safe, idempotent, one-time migration script to restore missing WorkspaceMember records
 * for existing Workspace documents.
 *
 * Safety guarantees:
 * - Does NOT delete, update, or mutate any Workspace documents.
 * - Validates that both workspace and owner exist and have valid ObjectIds.
 * - Uses idempotent upsert ($setOnInsert) so running multiple times produces no duplicates.
 * - Skips and clearly logs orphaned or invalid workspaces.
 * - Provides comprehensive execution logging and summary report.
 *
 * Execution:
 *   cd codecollab/backend
 *   node scripts/recoverWorkspaceMembers.js
 */

const path = require('path');
const dns = require('node:dns');

// Configure reliable DNS resolution
dns.setServers(['8.8.8.8']);

// Load backend environment variables
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const Workspace = require('../models/Workspace');
const WorkspaceMember = require('../models/WorkspaceMember');
const User = require('../models/User');

const runMigration = async () => {
  console.log('================================================================');
  console.log('       CodeCollab — WorkspaceMember Recovery Migration          ');
  console.log('================================================================');
  console.log(`[INIT] Timestamp: ${new Date().toISOString()}`);

  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error('[FATAL] MONGO_URI environment variable is not defined in backend/.env');
    process.exit(1);
  }

  try {
    if (mongoose.connection.readyState === 0) {
      console.log('[CONNECT] Connecting to MongoDB Atlas...');
      await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
      console.log(`[CONNECT] Successfully connected to MongoDB: host="${mongoose.connection.host}", database="${mongoose.connection.name}"`);
    } else {
      console.log(`[CONNECT] Reusing existing active MongoDB connection: database="${mongoose.connection.name}"`);
    }

    // 1. Read all existing Workspace documents (read-only)
    const workspaces = await Workspace.find({}).lean();
    console.log(`[FETCH] Found ${workspaces.length} total Workspace documents to process.\n`);

    const stats = {
      total: workspaces.length,
      recovered: 0,
      alreadyExisted: 0,
      skipped: 0,
      errors: 0,
    };

    // 2. Process each workspace document
    for (const ws of workspaces) {
      const wsIdStr = ws._id ? ws._id.toString() : 'UNKNOWN_ID';
      const wsName = ws.name || 'Unnamed Workspace';

      // Check workspace _id validity
      if (!ws._id || !mongoose.Types.ObjectId.isValid(ws._id)) {
        console.warn(`[SKIP] Workspace "${wsName}" (${wsIdStr}): Invalid workspace ObjectId format.`);
        stats.skipped++;
        continue;
      }

      // Check ownerId field presence and validity
      const rawOwnerId = ws.ownerId || ws.owner;
      if (!rawOwnerId || !mongoose.Types.ObjectId.isValid(rawOwnerId)) {
        console.warn(`[SKIP] Workspace "${wsName}" (${wsIdStr}): Missing or invalid ownerId (${rawOwnerId}).`);
        stats.skipped++;
        continue;
      }

      const workspaceObjectId = new mongoose.Types.ObjectId(ws._id);
      const ownerObjectId = new mongoose.Types.ObjectId(rawOwnerId);

      // Verify owner exists in User collection
      let ownerUser;
      try {
        ownerUser = await User.findById(ownerObjectId).lean();
      } catch (userErr) {
        console.error(`[ERROR] Workspace "${wsName}" (${wsIdStr}): Failed querying owner user ${ownerObjectId}:`, userErr.message);
        stats.errors++;
        continue;
      }

      if (!ownerUser) {
        console.warn(`[SKIP] Workspace "${wsName}" (${wsIdStr}): Owner user ${ownerObjectId} does not exist in User collection.`);
        stats.skipped++;
        continue;
      }

      // Check if membership already exists
      try {
        const existingMembership = await WorkspaceMember.findOne({
          workspaceId: workspaceObjectId,
          userId: ownerObjectId,
        }).lean();

        if (existingMembership) {
          console.log(`[EXISTS] Workspace "${wsName}" (${wsIdStr}): User "${ownerUser.name}" (${ownerUser.email}) already has membership with role "${existingMembership.role}".`);
          stats.alreadyExisted++;
          continue;
        }

        // Perform idempotent upsert to guarantee no race duplicates
        const joinedAtDate = ws.createdAt ? new Date(ws.createdAt) : new Date();

        await WorkspaceMember.findOneAndUpdate(
          {
            workspaceId: workspaceObjectId,
            userId: ownerObjectId,
          },
          {
            $setOnInsert: {
              workspaceId: workspaceObjectId,
              userId: ownerObjectId,
              role: 'OWNER',
              joinedAt: joinedAtDate,
            },
          },
          {
            upsert: true,
            returnDocument: 'after',
            setDefaultsOnInsert: true,
          }
        );

        console.log(`[RECOVERED] Workspace "${wsName}" (${wsIdStr}): Created missing OWNER membership for user "${ownerUser.name}" (${ownerUser.email}).`);
        stats.recovered++;
      } catch (memberErr) {
        console.error(`[ERROR] Workspace "${wsName}" (${wsIdStr}): Failed creating membership for owner ${ownerObjectId}:`, memberErr.message);
        stats.errors++;
      }
    }

    // 3. Final summary report
    console.log('\n================================================================');
    console.log('                   MIGRATION SUMMARY REPORT                     ');
    console.log('================================================================');
    console.log(`Total Workspace documents processed:     ${stats.total}`);
    console.log(`Missing OWNER memberships recovered:      ${stats.recovered}`);
    console.log(`Already existing memberships retained:   ${stats.alreadyExisted}`);
    console.log(`Skipped workspaces (invalid/no owner):   ${stats.skipped}`);
    console.log(`Errors encountered:                      ${stats.errors}`);
    console.log('================================================================');

    if (stats.errors > 0) {
      console.warn('[WARNING] Migration completed with some errors. Please review the logs above.');
    } else {
      console.log('[SUCCESS] WorkspaceMember recovery migration completed successfully.');
    }
  } catch (err) {
    console.error('[FATAL] Migration aborted due to unexpected error:', err);
    process.exitCode = 1;
  } finally {
    if (require.main === module) {
      try {
        await mongoose.disconnect();
        console.log('[DISCONNECT] Disconnected cleanly from MongoDB.');
      } catch (e) {
        console.error('[DISCONNECT] Error disconnecting from MongoDB:', e);
      }
    }
  }
};

// Execute if run directly from CLI
if (require.main === module) {
  runMigration();
}

module.exports = runMigration;
