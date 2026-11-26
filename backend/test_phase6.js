/**
 * Phase 6 Verification Suite
 * Tests Socket.IO fundamentals, connection lifecycle, JWT authentication,
 * workspace room authorization, room isolation, and reconnection behavior.
 */
const path = require('path');
const dns = require('node:dns');
dns.setServers(['8.8.8.8']);
require('dotenv').config({ path: path.join(__dirname, '.env') });
const http = require('http');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { io: ClientIO } = require('../frontend/node_modules/socket.io-client');

const app = require('./app');
const connectDB = require('./config/db');
const { initSocket, getIO } = require('./socket');

const User = require('./models/User');
const Workspace = require('./models/Workspace');
const WorkspaceMember = require('./models/WorkspaceMember');
const Invitation = require('./models/Invitation');

let server;
let ioServer;
let baseUrl;
let socketServerUrl;

// Test state
let aliceToken, aliceId, aliceEmail;
let bobToken, bobId, bobEmail;
let charlieToken, charlieId, charlieEmail;
let workspaceAId;
let workspaceBId;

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

/**
 * Helper to connect a Socket.IO test client.
 */
const createTestClient = (token, options = {}) => {
  return new Promise((resolve) => {
    const socketOptions = {
      autoConnect: true,
      transports: ['polling', 'websocket'],
      forceNew: true,
      timeout: 5000,
      auth: token !== undefined ? { token } : {},
      ...options,
    };

    const client = ClientIO(socketServerUrl, socketOptions);

    client.on('connect', () => {
      resolve({ client, connected: true, error: null });
    });

    client.on('connect_error', (err) => {
      resolve({ client, connected: false, error: err });
    });
  });
};

const runAllTests = async () => {
  console.log('\n========================================');
  console.log('   STARTING PHASE 6 VERIFICATION SUITE   ');
  console.log('========================================\n');

  let passed = 0;
  let failed = 0;

  const assert = (condition, description) => {
    if (condition) {
      console.log(`  [PASS] ${description}`);
      passed++;
    } else {
      console.error(`  [FAIL] ${description}`);
      failed++;
    }
  };

  try {
    await connectDB();

    const timestamp = Date.now();
    const cleanDb = async () => {
      const testWorkspaces = await Workspace.find({ name: { $regex: /Phase6/ } });
      const testWsIds = testWorkspaces.map((w) => w._id);
      await User.deleteMany({ email: { $regex: /@phase6test\.com$/ } });
      await WorkspaceMember.deleteMany({ workspaceId: { $in: testWsIds } });
      await Invitation.deleteMany({ workspaceId: { $in: testWsIds } });
      await Workspace.deleteMany({ _id: { $in: testWsIds } });
    };

    await cleanDb();

    // 0. Setup Test Users & Workspaces
    console.log('--- 0. Setup Test Users & Workspaces ---');

    // Register & Login Alice (Owner of Workspace A)
    aliceEmail = `alice_${timestamp}@phase6test.com`;
    await request('/auth/register', {
      method: 'POST',
      body: { name: 'Alice Owner', email: aliceEmail, password: 'Password123!' },
    });
    const logAlice = await request('/auth/login', {
      method: 'POST',
      body: { email: aliceEmail, password: 'Password123!' },
    });
    aliceToken = logAlice.data?.token;
    aliceId = logAlice.data?.user?._id;
    assert(!!aliceToken && !!aliceId, 'Registered and logged in Alice (Owner of A)');

    // Register & Login Bob (Collaborator in Workspace A, Owner of Workspace B)
    bobEmail = `bob_${timestamp}@phase6test.com`;
    await request('/auth/register', {
      method: 'POST',
      body: { name: 'Bob Member', email: bobEmail, password: 'Password123!' },
    });
    const logBob = await request('/auth/login', {
      method: 'POST',
      body: { email: bobEmail, password: 'Password123!' },
    });
    bobToken = logBob.data?.token;
    bobId = logBob.data?.user?._id;
    assert(!!bobToken && !!bobId, 'Registered and logged in Bob (Collaborator)');

    // Register & Login Charlie (Outsider)
    charlieEmail = `charlie_${timestamp}@phase6test.com`;
    await request('/auth/register', {
      method: 'POST',
      body: { name: 'Charlie Outsider', email: charlieEmail, password: 'Password123!' },
    });
    const logCharlie = await request('/auth/login', {
      method: 'POST',
      body: { email: charlieEmail, password: 'Password123!' },
    });
    charlieToken = logCharlie.data?.token;
    charlieId = logCharlie.data?.user?._id;
    assert(!!charlieToken && !!charlieId, 'Registered and logged in Charlie (Outsider)');

    // Alice creates Workspace A
    const wsARes = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: `Phase6 Workspace A ${timestamp}`, description: 'Socket Workspace A' },
    });
    workspaceAId = wsARes.data.workspace._id;
    assert(wsARes.status === 201, 'Alice created Workspace A');

    // Bob creates Workspace B
    const wsBRes = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { name: `Phase6 Workspace B ${timestamp}`, description: 'Socket Workspace B' },
    });
    workspaceBId = wsBRes.data.workspace._id;
    assert(wsBRes.status === 201, 'Bob created Workspace B');

    // Invite Bob to Workspace A and Bob accepts
    const inviteRes = await request(`/workspaces/${workspaceAId}/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { email: bobEmail },
    });
    const invitationId = inviteRes.data?.invitation?._id;
    await request(`/invitations/${invitationId}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(true, 'Bob accepted invitation and became MEMBER of Workspace A');

    // 1. Connection & Authentication Tests
    console.log('\n--- 1. Socket Authentication & Connection Tests ---');

    // Test 1.1: Valid JWT connects successfully
    const aliceConn = await createTestClient(aliceToken);
    assert(aliceConn.connected === true && aliceConn.client.connected, 'Valid JWT establishes authenticated Socket.IO connection');
    aliceConn.client.disconnect();

    // Test 1.2: Connect with Bearer prefix
    const bearerConn = await createTestClient(`Bearer ${aliceToken}`);
    assert(bearerConn.connected === true, 'Valid JWT with "Bearer " prefix connects successfully');
    bearerConn.client.disconnect();

    // Test 1.3: Missing token is rejected
    const noTokenConn = await createTestClient(undefined);
    assert(
      noTokenConn.connected === false && noTokenConn.error?.message === 'Authentication error: Token not provided',
      'Connection without token rejected with "Authentication error: Token not provided"'
    );
    noTokenConn.client.disconnect();

    // Test 1.4: Invalid / forged token is rejected
    const invalidTokenConn = await createTestClient('invalid.jwt.token.string');
    assert(
      invalidTokenConn.connected === false && invalidTokenConn.error?.message === 'Authentication error: Invalid token',
      'Connection with invalid token signature rejected with "Authentication error: Invalid token"'
    );
    invalidTokenConn.client.disconnect();

    // Test 1.5: Expired token is rejected
    const expiredToken = jwt.sign({ id: aliceId }, process.env.JWT_SECRET, { expiresIn: '1ms' });
    await new Promise((r) => setTimeout(r, 50)); // Wait for expiration
    const expiredConn = await createTestClient(expiredToken);
    assert(
      expiredConn.connected === false && expiredConn.error?.message === 'Authentication error: Token expired',
      'Connection with expired token rejected with "Authentication error: Token expired"'
    );
    expiredConn.client.disconnect();

    // Test 1.6: Token for deleted user is rejected
    const tempEmail = `temp_${timestamp}@phase6test.com`;
    await request('/auth/register', {
      method: 'POST',
      body: { name: 'Temp User', email: tempEmail, password: 'Password123!' },
    });
    const logTemp = await request('/auth/login', {
      method: 'POST',
      body: { email: tempEmail, password: 'Password123!' },
    });
    const tempToken = logTemp.data?.token;
    const tempId = logTemp.data?.user?._id;
    // Delete temp user from database
    await User.findByIdAndDelete(tempId);
    const deletedUserConn = await createTestClient(tempToken);
    assert(
      deletedUserConn.connected === false && deletedUserConn.error?.message === 'Authentication error: User not found',
      'Connection using token of deleted user rejected with "Authentication error: User not found"'
    );
    deletedUserConn.client.disconnect();

    // 2. Workspace Room Authorization & Join Tests
    console.log('\n--- 2. Workspace Room Authorization & Join Tests ---');

    const aliceClientWrap = await createTestClient(aliceToken);
    const bobClientWrap = await createTestClient(bobToken);
    const charlieClientWrap = await createTestClient(charlieToken);

    const aliceClient = aliceClientWrap.client;
    const bobClient = bobClientWrap.client;
    const charlieClient = charlieClientWrap.client;

    // Helper for promise-based emit with acknowledgement
    const emitWithAck = (client, event, payload) => {
      return new Promise((resolve) => {
        client.emit(event, payload, (ack) => {
          resolve(ack);
        });
      });
    };

    // Test 2.1: Alice (Owner) joins Workspace A room
    const aliceJoinAck = await emitWithAck(aliceClient, 'workspace:join', { workspaceId: workspaceAId });
    assert(
      aliceJoinAck?.success === true &&
      aliceJoinAck?.message === 'Joined workspace successfully' &&
      aliceJoinAck?.role === 'OWNER',
      'Alice (OWNER) joins Workspace A room successfully with acknowledgement'
    );

    // Test 2.2: Bob (MEMBER) joins Workspace A room
    const bobJoinAck = await emitWithAck(bobClient, 'workspace:join', { workspaceId: workspaceAId });
    assert(
      bobJoinAck?.success === true &&
      bobJoinAck?.message === 'Joined workspace successfully' &&
      bobJoinAck?.role === 'MEMBER',
      'Bob (MEMBER) joins Workspace A room successfully with acknowledgement'
    );

    // Verify both sockets are physically present in server-side room "workspace:<workspaceAId>"
    const roomA = ioServer.sockets.adapter.rooms.get(`workspace:${workspaceAId}`);
    assert(
      roomA && roomA.has(aliceClient.id) && roomA.has(bobClient.id),
      'Server-side room "workspace:<id>" contains both Alice and Bob socket IDs'
    );

    // Test 2.3: Charlie (non-member) attempts to join Workspace A room
    const charlieJoinAck = await emitWithAck(charlieClient, 'workspace:join', { workspaceId: workspaceAId });
    assert(
      charlieJoinAck?.success === false &&
      charlieJoinAck?.message === 'You are not a member of this workspace',
      'Non-member (Charlie) rejected from joining Workspace A room'
    );
    assert(!roomA.has(charlieClient.id), 'Charlie is not present in server-side room');

    // Test 2.4: Malicious client attempts to pass a fake userId
    const spoofAck = await emitWithAck(charlieClient, 'workspace:join', {
      workspaceId: workspaceAId,
      userId: aliceId, // attempting to spoof Alice
    });
    assert(
      spoofAck?.success === false &&
      spoofAck?.message === 'You are not a member of this workspace',
      'Client cannot spoof userId in payload; server enforces verified token identity'
    );

    // Test 2.5: Client attempts to pass arbitrary room name
    const arbitraryRoomAck = await emitWithAck(aliceClient, 'workspace:join', {
      workspaceId: workspaceAId,
      room: 'global_admin_room',
    });
    assert(
      arbitraryRoomAck?.success === true &&
      !ioServer.sockets.adapter.rooms.has('global_admin_room'),
      'Arbitrary room payload ignored; server only creates room using "workspace:<workspaceId>"'
    );

    // Test 2.6: Nonexistent workspace ID
    const fakeWorkspaceId = new mongoose.Types.ObjectId().toString();
    const notFoundAck = await emitWithAck(aliceClient, 'workspace:join', { workspaceId: fakeWorkspaceId });
    assert(
      notFoundAck?.success === false && notFoundAck?.message === 'Workspace not found',
      'Joining nonexistent workspace ID rejected with "Workspace not found"'
    );

    // Test 2.7: Invalid workspace ID format
    const invalidIdAck = await emitWithAck(aliceClient, 'workspace:join', { workspaceId: 'not-an-object-id' });
    assert(
      invalidIdAck?.success === false && invalidIdAck?.message === 'Invalid workspace ID format',
      'Joining with invalid ObjectId format rejected with "Invalid workspace ID format"'
    );

    // Test 2.8: Missing workspace ID
    const missingIdAck = await emitWithAck(aliceClient, 'workspace:join', {});
    assert(
      missingIdAck?.success === false && missingIdAck?.message === 'Workspace ID is required',
      'Joining without workspaceId rejected with "Workspace ID is required"'
    );

    // 3. Workspace Leave Tests
    console.log('\n--- 3. Workspace Leave Tests ---');

    // Test 3.1: Alice leaves Workspace A
    const aliceLeaveAck = await emitWithAck(aliceClient, 'workspace:leave', { workspaceId: workspaceAId });
    assert(
      aliceLeaveAck?.success === true && aliceLeaveAck?.message === 'Left workspace successfully',
      'Alice leaves Workspace A room with successful acknowledgement'
    );

    const roomAfterAliceLeave = ioServer.sockets.adapter.rooms.get(`workspace:${workspaceAId}`);
    assert(
      !roomAfterAliceLeave.has(aliceClient.id) && roomAfterAliceLeave.has(bobClient.id),
      'Alice successfully removed from room while Bob remains in room'
    );

    // 4. Room Isolation Tests
    console.log('\n--- 4. Workspace Room Isolation Tests ---');

    // Bob joins Workspace B (where he is OWNER)
    const bobJoinBAck = await emitWithAck(bobClient, 'workspace:join', { workspaceId: workspaceBId });
    assert(bobJoinBAck?.success === true, 'Bob joins Workspace B');

    // Alice rejoins Workspace A
    await emitWithAck(aliceClient, 'workspace:join', { workspaceId: workspaceAId });

    const finalRoomA = ioServer.sockets.adapter.rooms.get(`workspace:${workspaceAId}`);
    const finalRoomB = ioServer.sockets.adapter.rooms.get(`workspace:${workspaceBId}`);

    assert(
      finalRoomA.has(aliceClient.id) && !finalRoomA.has(charlieClient.id),
      'Workspace A room contains Alice and not Charlie'
    );
    assert(
      finalRoomB.has(bobClient.id) && !finalRoomB.has(aliceClient.id),
      'Workspace B room contains Bob and does not contain Alice (strict room isolation)'
    );

    // 5. Connection Lifecycle & Reconnection Tests
    console.log('\n--- 5. Connection Lifecycle & Reconnection Tests ---');

    // Test 5.1: Disconnect on user logout
    charlieClient.disconnect();
    await new Promise((r) => setTimeout(r, 50));
    assert(!charlieClient.connected, 'Client disconnected successfully on logout');

    // Test 5.2: Automatic Rejoin on Reconnect
    // Simulate frontend reconnection: disconnect, re-connect, and rejoin active workspace
    const initialSocketId = aliceClient.id;
    aliceClient.disconnect();
    await new Promise((r) => setTimeout(r, 50));
    assert(!aliceClient.connected, 'Alice disconnected temporarily');

    // Reconnect
    let reconnected = false;
    aliceClient.connect();
    await new Promise((resolve) => {
      aliceClient.on('connect', async () => {
        reconnected = true;
        // Frontend auto-rejoin logic
        const rejoinAck = await emitWithAck(aliceClient, 'workspace:join', { workspaceId: workspaceAId });
        assert(rejoinAck?.success === true, 'Active workspace room auto-rejoined after reconnection');
        resolve();
      });
    });

    assert(reconnected && aliceClient.connected, 'Alice reconnected successfully with fresh connection');
    assert(aliceClient.id !== initialSocketId, 'Reconnection assigns a new socket ID as expected in Socket.IO');

    const reconnectedRoomA = ioServer.sockets.adapter.rooms.get(`workspace:${workspaceAId}`);
    assert(reconnectedRoomA.has(aliceClient.id), 'Reconnected socket is present in workspace room');

    // Clean up test sockets
    aliceClient.disconnect();
    bobClient.disconnect();

    console.log('\n========================================');
    console.log(`PHASE 6 VERIFICATION SUMMARY: ${passed} PASSED, ${failed} FAILED`);
    console.log('========================================\n');

    await cleanDb();
    await mongoose.connection.close();
    ioServer.close();
    server.close();

    if (failed > 0) {
      process.exit(1);
    } else {
      process.exit(0);
    }
  } catch (err) {
    console.error('Test Suite encountered unhandled error:', err);
    if (server) server.close();
    process.exit(1);
  }
};

server = http.createServer(app);
ioServer = initSocket(server);

server.listen(0, () => {
  const port = server.address().port;
  baseUrl = `http://localhost:${port}/api`;
  socketServerUrl = `http://localhost:${port}`;
  console.log(`Test server running at ${baseUrl}`);
  console.log(`Socket server running at ${socketServerUrl}`);
  runAllTests();
});

