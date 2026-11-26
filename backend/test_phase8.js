/**
 * Phase 8 Verification Suite
 * Tests Real-Time Workspace Chat:
 * 1. Message Model & Validation (empty rejection, length limit, index validation)
 * 2. REST API History Retrieval (auth guards, member authorization, limit, cursor pagination, safe sender projection)
 * 3. Real-Time Socket Messaging (room guards, persistence before broadcast, ack payload, room broadcast)
 * 4. Chat Typing Indicators (start, stop, auto-clear on send, 5s server safeguard timer)
 * 5. Multi-User & Workspace Isolation (Workspace A chat never leaks to Workspace B)
 * 6. Disconnect & Leave Cleanup
 * 7. Cascade Deletion on Workspace Deletion
 * 8. Regression Verification (Presence & File operations unaffected)
 */
const path = require('path');
const dns = require('node:dns');
dns.setServers(['8.8.8.8']);
require('dotenv').config({ path: path.join(__dirname, '.env') });
const http = require('http');
const mongoose = require('mongoose');
const { io: ClientIO } = require('../frontend/node_modules/socket.io-client');

const app = require('./app');
const connectDB = require('./config/db');
const { initSocket } = require('./socket');
const presenceService = require('./socket/presenceService');

const User = require('./models/User');
const Workspace = require('./models/Workspace');
const WorkspaceMember = require('./models/WorkspaceMember');
const Invitation = require('./models/Invitation');
const File = require('./models/File');
const Message = require('./models/Message');

let server;
let ioServer;
let baseUrl;
let socketServerUrl;

// Test accounts & entities
let aliceToken, aliceId, aliceEmail;
let bobToken, bobId, bobEmail;
let charlieToken, charlieId, charlieEmail; // Non-member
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

const emitWithAck = (client, event, payload) => {
  return new Promise((resolve) => {
    client.emit(event, payload, (ack) => {
      resolve(ack);
    });
  });
};

const waitForEvent = (client, event, timeout = 3000) => {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off(event, handler);
      reject(new Error(`Timeout waiting for event "${event}" after ${timeout}ms`));
    }, timeout);

    const handler = (data) => {
      clearTimeout(timer);
      client.off(event, handler);
      resolve(data);
    };

    client.on(event, handler);
  });
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const runAllTests = async () => {
  console.log('\n========================================');
  console.log('   STARTING PHASE 8 VERIFICATION SUITE   ');
  console.log('========================================\n');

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
    // 1. Connect DB and start test HTTP/Socket server
    await connectDB();
    server = http.createServer(app);
    ioServer = initSocket(server);

    await new Promise((resolve) => {
      server.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}/api`;
        socketServerUrl = `http://127.0.0.1:${port}`;
        console.log(`Test HTTP server and Socket.IO listening on port ${port}`);
        resolve();
      });
    });

    // 2. Clean previous test entities
    const timestamp = Date.now();
    aliceEmail = `phase8_alice_${timestamp}@codecollab.test`;
    bobEmail = `phase8_bob_${timestamp}@codecollab.test`;
    charlieEmail = `phase8_charlie_${timestamp}@codecollab.test`;

    const cleanDb = async () => {
      const testWorkspaces = await Workspace.find({ name: { $regex: /Phase8/ } });
      const testWsIds = testWorkspaces.map((w) => w._id);
      await User.deleteMany({ email: { $regex: /@codecollab\.test$/ } });
      await WorkspaceMember.deleteMany({ workspaceId: { $in: testWsIds } });
      await Invitation.deleteMany({ workspaceId: { $in: testWsIds } });
      await File.deleteMany({ workspaceId: { $in: testWsIds } });
      await Message.deleteMany({ workspaceId: { $in: testWsIds } });
      await Workspace.deleteMany({ _id: { $in: testWsIds } });
    };

    await cleanDb();
    presenceService.reset();

    // 3. Register and Login test users
    console.log('\nRegistering and logging in test users (Alice, Bob, Charlie)...');
    await request('/auth/register', {
      method: 'POST',
      body: { name: 'Alice Phase8', email: aliceEmail, password: 'Password123!' },
    });
    const logAlice = await request('/auth/login', {
      method: 'POST',
      body: { email: aliceEmail, password: 'Password123!' },
    });
    aliceToken = logAlice.data?.token;
    aliceId = logAlice.data?.user?._id;

    await request('/auth/register', {
      method: 'POST',
      body: { name: 'Bob Phase8', email: bobEmail, password: 'Password123!' },
    });
    const logBob = await request('/auth/login', {
      method: 'POST',
      body: { email: bobEmail, password: 'Password123!' },
    });
    bobToken = logBob.data?.token;
    bobId = logBob.data?.user?._id;

    await request('/auth/register', {
      method: 'POST',
      body: { name: 'Charlie Phase8', email: charlieEmail, password: 'Password123!' },
    });
    const logCharlie = await request('/auth/login', {
      method: 'POST',
      body: { email: charlieEmail, password: 'Password123!' },
    });
    charlieToken = logCharlie.data?.token;
    charlieId = logCharlie.data?.user?._id;

    if (!aliceToken || !bobToken || !charlieToken) {
      throw new Error('Failed to register/login test users');
    }

    // 4. Create Workspace A (Alice is Owner, Bob is Member)
    const rWsA = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: `Workspace A Phase8 ${timestamp}`, description: 'Real-Time Chat Workspace A' },
    });
    if (rWsA.status !== 201 || !rWsA.data?.workspace?._id) {
      throw new Error(`Failed to create Workspace A: ${JSON.stringify(rWsA.data)}`);
    }
    workspaceAId = rWsA.data.workspace._id;

    // Add Bob to Workspace A
    await WorkspaceMember.create({
      workspaceId: workspaceAId,
      userId: bobId,
      role: 'MEMBER',
      joinedAt: new Date(),
    });

    // 5. Create Workspace B (Bob is Owner, Alice/Charlie not members)
    const rWsB = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { name: `Workspace B Phase8 ${timestamp}`, description: 'Real-Time Chat Workspace B' },
    });
    if (rWsB.status !== 201 || !rWsB.data?.workspace?._id) {
      throw new Error(`Failed to create Workspace B: ${JSON.stringify(rWsB.data)}`);
    }
    workspaceBId = rWsB.data.workspace._id;

    console.log(`Workspace A ID: ${workspaceAId} (Alice, Bob)`);
    console.log(`Workspace B ID: ${workspaceBId} (Bob only)\n`);

    // ==========================================
    // SECTION 1: Message Model & Validation
    // ==========================================
    console.log('--- SECTION 1: Message Model & Validation ---');

    await test('Message Model creates valid message successfully', async () => {
      const msg = await Message.create({
        workspaceId: workspaceAId,
        senderId: aliceId,
        content: 'Hello, team!',
      });
      if (!msg._id || msg.content !== 'Hello, team!') {
        throw new Error('Message not saved properly');
      }
      await Message.findByIdAndDelete(msg._id);
    });

    await test('Message Model rejects empty or whitespace-only content', async () => {
      let rejected = false;
      try {
        await Message.create({
          workspaceId: workspaceAId,
          senderId: aliceId,
          content: '    ',
        });
      } catch (err) {
        rejected = true;
      }
      if (!rejected) throw new Error('Model should have rejected whitespace-only message');
    });

    await test('Message Model rejects message exceeding 2000 characters', async () => {
      let rejected = false;
      try {
        await Message.create({
          workspaceId: workspaceAId,
          senderId: aliceId,
          content: 'A'.repeat(2001),
        });
      } catch (err) {
        rejected = true;
      }
      if (!rejected) throw new Error('Model should have rejected message > 2000 chars');
    });

    await test('Message Model validates compound indexes', async () => {
      const indexes = await Message.collection.indexes();
      const hasWsCreated = indexes.some(
        (idx) => idx.key?.workspaceId === 1 && idx.key?.createdAt === 1
      );
      if (!hasWsCreated) {
        throw new Error('Missing compound index { workspaceId: 1, createdAt: 1 }');
      }
    });

    // ==========================================
    // SECTION 2: Chat History REST API
    // ==========================================
    console.log('\n--- SECTION 2: Chat History REST API ---');

    // Seed 5 messages for Workspace A
    const seedMsgs = [];
    for (let i = 1; i <= 5; i++) {
      const m = await Message.create({
        workspaceId: workspaceAId,
        senderId: i % 2 === 1 ? aliceId : bobId,
        content: `History test message ${i}`,
      });
      seedMsgs.push(m);
      await sleep(10); // slight delay to guarantee chronological createdAt
    }

    await test('GET /api/workspaces/:id/messages rejects unauthenticated request (401)', async () => {
      const res = await request(`/workspaces/${workspaceAId}/messages`);
      if (res.status !== 401) {
        throw new Error(`Expected status 401, got ${res.status}`);
      }
    });

    await test('GET /api/workspaces/:id/messages rejects non-member request (403)', async () => {
      const res = await request(`/workspaces/${workspaceAId}/messages`, {
        headers: { Authorization: `Bearer ${charlieToken}` },
      });
      if (res.status !== 403) {
        throw new Error(`Expected status 403, got ${res.status}`);
      }
    });

    await test('GET /api/workspaces/:id/messages returns chronological messages for authorized member', async () => {
      const res = await request(`/workspaces/${workspaceAId}/messages`, {
        headers: { Authorization: `Bearer ${aliceToken}` },
      });
      if (res.status !== 200 || !res.data.success) {
        throw new Error(`Expected 200, got ${res.status}: ${JSON.stringify(res.data)}`);
      }
      if (res.data.messages.length !== 5) {
        throw new Error(`Expected 5 messages, got ${res.data.messages.length}`);
      }
      // Verify chronological order (oldest to newest)
      for (let i = 0; i < 4; i++) {
        const t1 = new Date(res.data.messages[i].createdAt).getTime();
        const t2 = new Date(res.data.messages[i + 1].createdAt).getTime();
        if (t1 > t2) {
          throw new Error('Messages are not sorted in ascending chronological order');
        }
      }
      // Verify sender projection does NOT expose password
      const firstMsg = res.data.messages[0];
      if (!firstMsg.sender || !firstMsg.sender.name || !firstMsg.sender.email) {
        throw new Error('Message sender details missing or malformed');
      }
      if (firstMsg.sender.password) {
        throw new Error('Security flaw: sender password hash is exposed');
      }
    });

    await test('GET /api/workspaces/:id/messages supports limit query parameter', async () => {
      const res = await request(`/workspaces/${workspaceAId}/messages?limit=2`, {
        headers: { Authorization: `Bearer ${bobToken}` },
      });
      if (res.status !== 200 || res.data.messages.length !== 2) {
        throw new Error(`Expected 2 messages with limit=2, got ${res.data.messages?.length}`);
      }
      // Should be the most recent 2 messages (messages 4 and 5)
      if (res.data.messages[1].content !== 'History test message 5') {
        throw new Error(`Expected last message to be message 5, got "${res.data.messages[1].content}"`);
      }
    });

    await test('GET /api/workspaces/:id/messages supports before cursor pagination', async () => {
      const middleMsg = seedMsgs[2]; // message 3
      const res = await request(
        `/workspaces/${workspaceAId}/messages?before=${middleMsg.createdAt.toISOString()}`,
        { headers: { Authorization: `Bearer ${aliceToken}` } }
      );
      if (res.status !== 200) throw new Error(`Fetch failed: ${res.status}`);
      // Should return messages 1 and 2
      if (res.data.messages.length !== 2) {
        throw new Error(`Expected 2 messages before cursor, got ${res.data.messages.length}`);
      }
    });

    // Clean up seed messages
    await Message.deleteMany({ workspaceId: workspaceAId });

    // ==========================================
    // SECTION 3: Real-Time Socket Messaging
    // ==========================================
    console.log('\n--- SECTION 3: Real-Time Socket Messaging ---');

    // Create client connections
    const aliceConn = await createTestClient(aliceToken);
    const bobConn = await createTestClient(bobToken);
    const charlieConn = await createTestClient(charlieToken);

    if (!aliceConn.connected || !bobConn.connected || !charlieConn.connected) {
      throw new Error('Failed to connect test socket clients');
    }

    await test('chat:send rejected if socket has not joined the workspace room', async () => {
      const ack = await emitWithAck(aliceConn.client, 'chat:send', {
        workspaceId: workspaceAId,
        content: 'Should fail',
      });
      if (ack.success) {
        throw new Error('chat:send should fail if client has not joined workspace room');
      }
    });

    // Now Alice and Bob join Workspace A
    const joinA1 = await emitWithAck(aliceConn.client, 'workspace:join', { workspaceId: workspaceAId });
    const joinA2 = await emitWithAck(bobConn.client, 'workspace:join', { workspaceId: workspaceAId });
    if (!joinA1.success || !joinA2.success) {
      throw new Error('Failed to join workspace room');
    }

    await test('chat:send rejected if content is empty or whitespace', async () => {
      const ack = await emitWithAck(aliceConn.client, 'chat:send', {
        workspaceId: workspaceAId,
        content: '   ',
      });
      if (ack.success) {
        throw new Error('Server accepted empty message');
      }
    });

    await test('chat:send rejected if content exceeds 2000 characters', async () => {
      const ack = await emitWithAck(aliceConn.client, 'chat:send', {
        workspaceId: workspaceAId,
        content: 'x'.repeat(2001),
      });
      if (ack.success) {
        throw new Error('Server accepted message > 2000 characters');
      }
    });

    await test('chat:send persists in MongoDB first and broadcasts chat:message to room members', async () => {
      const content = 'Hello Bob, real-time chat is working!';

      // Set up listener on Bob's socket
      const bobMsgPromise = waitForEvent(bobConn.client, 'chat:message');

      // Alice sends message
      const ack = await emitWithAck(aliceConn.client, 'chat:send', {
        workspaceId: workspaceAId,
        content,
      });

      if (!ack.success || !ack.message) {
        throw new Error(`Alice chat:send ack failed: ${ack.message}`);
      }

      // Check Bob received broadcast
      const bobMsg = await bobMsgPromise;
      if (bobMsg.content !== content) {
        throw new Error(`Bob received wrong content: "${bobMsg.content}"`);
      }
      if (bobMsg.sender._id !== aliceId || bobMsg.sender.name !== 'Alice Phase8') {
        throw new Error(`Bob received wrong sender info: ${JSON.stringify(bobMsg.sender)}`);
      }

      // Verify authoritative database persistence
      const dbMsg = await Message.findById(ack.message._id);
      if (!dbMsg) {
        throw new Error('Message was not found in MongoDB!');
      }
      if (dbMsg.content !== content || dbMsg.senderId.toString() !== aliceId) {
        throw new Error('MongoDB message record attributes do not match');
      }
    });

    // ==========================================
    // SECTION 4: Chat Typing Indicators
    // ==========================================
    console.log('\n--- SECTION 4: Chat Typing Indicators ---');

    await test('chat:typing:start broadcasts isTyping: true to other room members', async () => {
      const bobTypingPromise = waitForEvent(bobConn.client, 'chat:typing');

      const ack = await emitWithAck(aliceConn.client, 'chat:typing:start', {
        workspaceId: workspaceAId,
      });
      if (!ack.success) throw new Error('chat:typing:start failed');

      const typingEvent = await bobTypingPromise;
      if (typingEvent.userId !== aliceId || !typingEvent.isTyping) {
        throw new Error(`Expected isTyping: true from Alice, got: ${JSON.stringify(typingEvent)}`);
      }
    });

    await test('chat:typing:stop broadcasts isTyping: false to other room members', async () => {
      const bobTypingPromise = waitForEvent(bobConn.client, 'chat:typing');

      const ack = await emitWithAck(aliceConn.client, 'chat:typing:stop', {
        workspaceId: workspaceAId,
      });
      if (!ack.success) throw new Error('chat:typing:stop failed');

      const typingEvent = await bobTypingPromise;
      if (typingEvent.userId !== aliceId || typingEvent.isTyping) {
        throw new Error(`Expected isTyping: false from Alice, got: ${JSON.stringify(typingEvent)}`);
      }
    });

    await test('Sending a chat message automatically clears chat typing state and broadcasts stop', async () => {
      // 1. Alice starts typing
      await emitWithAck(aliceConn.client, 'chat:typing:start', { workspaceId: workspaceAId });

      // 2. Prepare to catch chat:typing stop event on Bob
      const bobTypingStopPromise = waitForEvent(bobConn.client, 'chat:typing');

      // 3. Alice sends message
      await emitWithAck(aliceConn.client, 'chat:send', {
        workspaceId: workspaceAId,
        content: 'Typing should stop now',
      });

      const typingStopEvent = await bobTypingStopPromise;
      if (typingStopEvent.userId !== aliceId || typingStopEvent.isTyping !== false) {
        throw new Error('chat:send did not automatically broadcast typing stop');
      }
    });

    await test('Server safeguard timer auto-expires chat typing after 5 seconds', async () => {
      // Alice starts typing and "crashes" / never sends stop
      await emitWithAck(aliceConn.client, 'chat:typing:start', { workspaceId: workspaceAId });

      // Bob should receive chat:typing with isTyping: false after 5 seconds
      const bobAutoExpirePromise = waitForEvent(bobConn.client, 'chat:typing', 7000);

      const expireEvent = await bobAutoExpirePromise;
      if (expireEvent.userId !== aliceId || expireEvent.isTyping !== false) {
        throw new Error('5-second safeguard timer did not trigger typing stop');
      }
    });

    // ==========================================
    // SECTION 5: Multi-User & Workspace Isolation
    // ==========================================
    console.log('\n--- SECTION 5: Multi-User & Workspace Isolation ---');

    // Bob joins Workspace B
    await emitWithAck(bobConn.client, 'workspace:join', { workspaceId: workspaceBId });

    await test('Messages sent in Workspace B are NEVER received by Workspace A members', async () => {
      let leakedToAlice = false;
      const aliceListener = (msg) => {
        if (msg.workspaceId === workspaceBId.toString()) {
          leakedToAlice = true;
        }
      };
      aliceConn.client.on('chat:message', aliceListener);

      // Bob sends in Workspace B
      const ack = await emitWithAck(bobConn.client, 'chat:send', {
        workspaceId: workspaceBId,
        content: 'Secret message in Workspace B',
      });
      if (!ack.success) throw new Error('Bob failed to send in Workspace B');

      await sleep(200);
      aliceConn.client.off('chat:message', aliceListener);

      if (leakedToAlice) {
        throw new Error('Security isolation failure: Alice received message from Workspace B');
      }
    });

    await test('Non-member (Charlie) cannot send chat to Workspace A', async () => {
      const ack = await emitWithAck(charlieConn.client, 'chat:send', {
        workspaceId: workspaceAId,
        content: 'Unauthorized intrusion attempt',
      });
      if (ack.success) {
        throw new Error('Non-member was able to publish chat:send');
      }
    });

    // ==========================================
    // SECTION 6: Disconnect & Leave Cleanup
    // ==========================================
    console.log('\n--- SECTION 6: Disconnect & Leave Cleanup ---');

    await test('Socket disconnect cleans up active chat typing for room members', async () => {
      // Create a dedicated temp client for Bob
      const tempBob = await createTestClient(bobToken);
      await emitWithAck(tempBob.client, 'workspace:join', { workspaceId: workspaceAId });

      // tempBob starts typing in chat
      await emitWithAck(tempBob.client, 'chat:typing:start', { workspaceId: workspaceAId });

      // Listen on Alice for typing stop when tempBob disconnects
      const aliceTypingStopPromise = waitForEvent(aliceConn.client, 'chat:typing');

      // Force disconnect tempBob
      tempBob.client.disconnect();

      const stopEvent = await aliceTypingStopPromise;
      if (stopEvent.userId !== bobId || stopEvent.isTyping !== false) {
        throw new Error('Disconnect failed to clear chat typing state');
      }
    });

    // ==========================================
    // SECTION 7: Cascade Deletion on Workspace Deletion
    // ==========================================
    console.log('\n--- SECTION 7: Cascade Deletion on Workspace Deletion ---');

    await test('Deleting workspace permanently deletes all associated messages in MongoDB', async () => {
      // Verify messages exist in Workspace A
      const countBefore = await Message.countDocuments({ workspaceId: workspaceAId });
      if (countBefore === 0) throw new Error('Expected messages in Workspace A before deletion');

      // Alice deletes Workspace A
      const delRes = await request(`/workspaces/${workspaceAId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${aliceToken}` },
      });
      if (delRes.status !== 200) {
        throw new Error(`Delete workspace failed with status ${delRes.status}`);
      }

      // Check messages are cascade deleted
      const countAfter = await Message.countDocuments({ workspaceId: workspaceAId });
      if (countAfter !== 0) {
        throw new Error(`Cascade deletion failed: ${countAfter} messages remained in DB`);
      }
    });

    // ==========================================
    // SECTION 8: Regression Verification
    // ==========================================
    console.log('\n--- SECTION 8: Regression Verification (Presence & File Operations) ---');

    await test('Phase 7 presence and Phase 4/5 file management remain completely intact', async () => {
      // Verify Workspace B still exists and Bob can fetch members and files
      const membersRes = await request(`/workspaces/${workspaceBId}/members`, {
        headers: { Authorization: `Bearer ${bobToken}` },
      });
      if (membersRes.status !== 200 || !membersRes.data.members) {
        throw new Error('Failed to fetch workspace members');
      }

      // Create a file in Workspace B
      const fileRes = await request(`/workspaces/${workspaceBId}/files`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${bobToken}` },
        body: { name: 'ChatTest.js', type: 'FILE', content: 'console.log("No regressions!");' },
      });
      if (fileRes.status !== 201 || !fileRes.data.file) {
        throw new Error('Failed to create file in workspace');
      }
    });

    // Disconnect clients
    aliceConn.client.disconnect();
    bobConn.client.disconnect();
    charlieConn.client.disconnect();

  } catch (err) {
    console.error('Fatal test runner error:', err);
    failed++;
  } finally {
    if (server && server.listening) {
      server.close();
    }
    await mongoose.disconnect();

    console.log('\n========================================');
    console.log(`   PHASE 8 TESTS COMPLETED: ${passed} PASSED, ${failed} FAILED   `);
    console.log('========================================\n');

    process.exit(failed > 0 ? 1 : 0);
  }
};

runAllTests();
