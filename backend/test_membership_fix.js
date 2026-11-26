/**
 * Test Suite for WorkspaceMember Creation, Retrieval, and Migration Recovery
 */
const path = require('path');
const dns = require('node:dns');
dns.setServers(['8.8.8.8']);
require('dotenv').config({ path: path.join(__dirname, '.env') });
const http = require('http');
const mongoose = require('mongoose');

const app = require('./app');
const connectDB = require('./config/db');
const Workspace = require('./models/Workspace');
const WorkspaceMember = require('./models/WorkspaceMember');
const User = require('./models/User');
const runMigration = require('./scripts/recoverWorkspaceMembers');

let server;
let baseUrl;

const request = async (endpoint, options = {}) => {
  const url = `${baseUrl}${endpoint}`;
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  const fetchOptions = {
    method: options.method || 'GET',
    headers,
  };
  if (options.body) {
    fetchOptions.body = JSON.stringify(options.body);
  }

  const res = await fetch(url, fetchOptions);
  let data = null;
  try {
    data = await res.json();
  } catch (e) {}
  return { status: res.status, data };
};

const runTests = async () => {
  console.log('\n======================================================');
  console.log('   STARTING WORKSPACEMEMBER FIX VERIFICATION SUITE   ');
  console.log('======================================================\n');

  let passed = 0;
  let failed = 0;

  const test = async (name, fn) => {
    try {
      await fn();
      console.log(`[PASS] ${name}`);
      passed++;
    } catch (err) {
      console.error(`[FAIL] ${name}`);
      console.error(`       Error: ${err.message}`);
      failed++;
    }
  };

  try {
    await connectDB();
    server = http.createServer(app);

    await new Promise((resolve) => {
      server.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}/api`;
        console.log(`Test HTTP server listening on port ${port}`);
        resolve();
      });
    });

    const timestamp = Date.now();
    const userAEmail = `test_owner_${timestamp}@example.com`;
    const userBEmail = `test_member_${timestamp}@example.com`;
    const userCEmail = `test_outsider_${timestamp}@example.com`;

    // 1. Register test users
    await request('/auth/register', {
      method: 'POST',
      body: { name: 'Owner User', email: userAEmail, password: 'Password123!' },
    });
    const logA = await request('/auth/login', {
      method: 'POST',
      body: { email: userAEmail, password: 'Password123!' },
    });
    const tokenA = logA.data?.token;
    const userIdA = logA.data?.user?._id;

    await request('/auth/register', {
      method: 'POST',
      body: { name: 'Member User', email: userBEmail, password: 'Password123!' },
    });
    const logB = await request('/auth/login', {
      method: 'POST',
      body: { email: userBEmail, password: 'Password123!' },
    });
    const tokenB = logB.data?.token;
    const userIdB = logB.data?.user?._id;

    await request('/auth/register', {
      method: 'POST',
      body: { name: 'Outsider User', email: userCEmail, password: 'Password123!' },
    });
    const logC = await request('/auth/login', {
      method: 'POST',
      body: { email: userCEmail, password: 'Password123!' },
    });
    const tokenC = logC.data?.token;
    const userIdC = logC.data?.user?._id;

    let createdWsId = null;

    // Test 1: Workspace creation creates Workspace and WorkspaceMember documents
    await test('POST /api/workspaces creates both Workspace and WorkspaceMember with role OWNER', async () => {
      const res = await request('/workspaces', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenA}` },
        body: { name: `Test Workspace ${timestamp}`, description: 'Created for testing membership fix' },
      });

      if (res.status !== 201 || !res.data.success) {
        throw new Error(`Workspace creation failed: ${JSON.stringify(res.data)}`);
      }

      createdWsId = res.data.workspace._id;

      // Verify Workspace in DB
      const wsDoc = await Workspace.findById(createdWsId);
      if (!wsDoc) throw new Error('Workspace document was not saved in DB');
      if (wsDoc.ownerId.toString() !== userIdA.toString()) {
        throw new Error(`Expected ownerId ${userIdA}, got ${wsDoc.ownerId}`);
      }

      // Verify WorkspaceMember in DB
      const memberDoc = await WorkspaceMember.findOne({
        workspaceId: createdWsId,
        userId: userIdA,
      });

      if (!memberDoc) {
        throw new Error('WorkspaceMember document was NOT created for the owner');
      }

      if (memberDoc.role !== 'OWNER') {
        throw new Error(`Expected role 'OWNER', got '${memberDoc.role}'`);
      }

      if (!(memberDoc.workspaceId instanceof mongoose.Types.ObjectId)) {
        throw new Error('workspaceId is not an instance of mongoose.Types.ObjectId');
      }

      if (!(memberDoc.userId instanceof mongoose.Types.ObjectId)) {
        throw new Error('userId is not an instance of mongoose.Types.ObjectId');
      }
    });

    // Test 2: Adding Member to workspace
    await test('Adding a user as MEMBER creates distinct WorkspaceMember record', async () => {
      const memberRecord = await WorkspaceMember.create({
        workspaceId: new mongoose.Types.ObjectId(createdWsId),
        userId: new mongoose.Types.ObjectId(userIdB),
        role: 'MEMBER',
      });

      if (!memberRecord || memberRecord.role !== 'MEMBER') {
        throw new Error('Failed to create MEMBER record');
      }

      const totalMembers = await WorkspaceMember.countDocuments({ workspaceId: createdWsId });
      if (totalMembers !== 2) {
        throw new Error(`Expected 2 members in workspace, got ${totalMembers}`);
      }
    });

    // Test 3: GET /api/workspaces returns workspaces where user is OWNER or MEMBER
    await test('GET /api/workspaces returns workspace for OWNER', async () => {
      const res = await request('/workspaces', {
        headers: { Authorization: `Bearer ${tokenA}` },
      });

      if (res.status !== 200 || !res.data.success) {
        throw new Error(`Failed to fetch workspaces for Owner: ${res.status}`);
      }

      const found = res.data.workspaces.find((w) => w._id.toString() === createdWsId.toString());
      if (!found) {
        throw new Error('Workspace was not returned for OWNER');
      }
      if (found.role !== 'OWNER') {
        throw new Error(`Expected role 'OWNER', got '${found.role}'`);
      }
    });

    await test('GET /api/workspaces returns workspace for MEMBER', async () => {
      const res = await request('/workspaces', {
        headers: { Authorization: `Bearer ${tokenB}` },
      });

      if (res.status !== 200 || !res.data.success) {
        throw new Error(`Failed to fetch workspaces for Member: ${res.status}`);
      }

      const found = res.data.workspaces.find((w) => w._id.toString() === createdWsId.toString());
      if (!found) {
        throw new Error('Workspace was not returned for MEMBER');
      }
      if (found.role !== 'MEMBER') {
        throw new Error(`Expected role 'MEMBER', got '${found.role}'`);
      }
    });

    await test('GET /api/workspaces does NOT return workspace for Outsider', async () => {
      const res = await request('/workspaces', {
        headers: { Authorization: `Bearer ${tokenC}` },
      });

      if (res.status !== 200 || !res.data.success) {
        throw new Error(`Failed to fetch workspaces for Outsider: ${res.status}`);
      }

      const found = res.data.workspaces.find((w) => w._id.toString() === createdWsId.toString());
      if (found) {
        throw new Error('Security flaw: Outsider saw workspace they are not member of');
      }
    });

    // Test 4: Authorization rules on GET /api/workspaces/:id
    await test('GET /api/workspaces/:id allows OWNER and MEMBER, blocks OUTSIDER (403)', async () => {
      const resOwner = await request(`/workspaces/${createdWsId}`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      if (resOwner.status !== 200) throw new Error(`Owner should be allowed: ${resOwner.status}`);

      const resMember = await request(`/workspaces/${createdWsId}`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      });
      if (resMember.status !== 200) throw new Error(`Member should be allowed: ${resMember.status}`);

      const resOutsider = await request(`/workspaces/${createdWsId}`, {
        headers: { Authorization: `Bearer ${tokenC}` },
      });
      if (resOutsider.status !== 403) throw new Error(`Outsider should get 403, got ${resOutsider.status}`);
    });

    // Test 5: Migration Recovery Simulation
    await test('Migration script restores missing WorkspaceMember records idempotently', async () => {
      // Simulate missing WorkspaceMember record for user C creating a workspace directly in DB without member record
      const orphanWorkspace = await Workspace.create({
        name: `Simulated Legacy Workspace ${timestamp}`,
        description: 'Missing WorkspaceMember record test',
        ownerId: new mongoose.Types.ObjectId(userIdC),
      });

      // Confirm no WorkspaceMember exists for this workspace
      const countBefore = await WorkspaceMember.countDocuments({ workspaceId: orphanWorkspace._id });
      if (countBefore !== 0) throw new Error('Expected 0 members initially');

      // Run migration
      await runMigration();

      // Verify WorkspaceMember was created
      const recoveredMember = await WorkspaceMember.findOne({
        workspaceId: orphanWorkspace._id,
        userId: userIdC,
      });

      if (!recoveredMember) {
        throw new Error('Migration did not recover missing WorkspaceMember record');
      }
      if (recoveredMember.role !== 'OWNER') {
        throw new Error(`Expected role 'OWNER', got '${recoveredMember.role}'`);
      }

      // Re-run migration to test idempotency
      await runMigration();

      const countAfter = await WorkspaceMember.countDocuments({ workspaceId: orphanWorkspace._id });
      if (countAfter !== 1) {
        throw new Error(`Idempotency failure: Expected 1 membership record, got ${countAfter}`);
      }

      // Cleanup simulated workspace and member
      await WorkspaceMember.deleteMany({ workspaceId: orphanWorkspace._id });
      await Workspace.findByIdAndDelete(orphanWorkspace._id);
    });

    // Clean up test workspace and members created by this test
    if (createdWsId) {
      await WorkspaceMember.deleteMany({ workspaceId: createdWsId });
      await Workspace.findByIdAndDelete(createdWsId);
    }
    await User.deleteMany({ _id: { $in: [userIdA, userIdB, userIdC] } });

  } catch (err) {
    console.error('Fatal test error:', err);
    failed++;
  } finally {
    if (server && server.listening) {
      server.close();
    }
    await mongoose.disconnect();

    console.log('\n======================================================');
    console.log(`   TESTS COMPLETED: ${passed} PASSED, ${failed} FAILED   `);
    console.log('======================================================\n');

    process.exit(failed > 0 ? 1 : 0);
  }
};

runTests();
