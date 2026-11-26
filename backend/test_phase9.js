/**
 * Phase 9 Verification Suite: Real-Time Code Synchronization
 * 
 * Verifies:
 * 1. Socket Authentication & Workspace Room Access
 * 2. File Validation (File exists, belongs to workspace, is a FILE not a FOLDER)
 * 3. Content Validation (must be string, size limit)
 * 4. Real-time Broadcasting (sender excluded, room members receive file:code-update)
 * 5. Two-Way Collaborative Code Synchronization (User A -> User B, User B -> User A)
 * 6. Multi-file Isolation (changes on File 1 do not leak to File 2)
 * 7. Cross-Workspace Isolation (Workspace A changes never leak to Workspace B)
 * 8. Nonmember & Unauthorized Rejections
 * 9. Reconnection & Persistence Compatibility (manual Save API persists to MongoDB)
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
const File = require('./models/File');

let server;
let ioServer;
let baseUrl;
let socketServerUrl;

// Test accounts & entities
let aliceToken, aliceId, aliceEmail;
let bobToken, bobId, bobEmail;
let charlieToken, charlieId, charlieEmail; // Outsider to Workspace A
let workspaceAId;
let workspaceBId;
let fileA1Id; // In Workspace A
let fileA2Id; // In Workspace A
let folderAId; // Folder in Workspace A
let fileBId; // In Workspace B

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
  console.log('\n======================================================');
  console.log('   STARTING PHASE 9 CODE SYNCHRONIZATION TEST SUITE   ');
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

    // Clean up only previous Phase 9 test entities
    const timestamp = Date.now();
    aliceEmail = `phase9_alice_${timestamp}@codecollab.test`;
    bobEmail = `phase9_bob_${timestamp}@codecollab.test`;
    charlieEmail = `phase9_charlie_${timestamp}@codecollab.test`;

    const cleanDb = async () => {
      const testWorkspaces = await Workspace.find({ name: { $regex: /Phase9/ } });
      const testWsIds = testWorkspaces.map((w) => w._id);
      await User.deleteMany({ email: { $regex: /@codecollab\.test$/ } });
      await WorkspaceMember.deleteMany({ workspaceId: { $in: testWsIds } });
      await File.deleteMany({ workspaceId: { $in: testWsIds } });
      await Workspace.deleteMany({ _id: { $in: testWsIds } });
    };

    await cleanDb();
    presenceService.reset();

    // Register and login Alice (Owner), Bob (Member), Charlie (Outsider)
    console.log('Registering and logging in test users...');
    await request('/auth/register', {
      method: 'POST',
      body: { name: 'Alice Phase9', email: aliceEmail, password: 'Password123!' },
    });
    const logAlice = await request('/auth/login', {
      method: 'POST',
      body: { email: aliceEmail, password: 'Password123!' },
    });
    aliceToken = logAlice.data?.token;
    aliceId = logAlice.data?.user?._id;

    await request('/auth/register', {
      method: 'POST',
      body: { name: 'Bob Phase9', email: bobEmail, password: 'Password123!' },
    });
    const logBob = await request('/auth/login', {
      method: 'POST',
      body: { email: bobEmail, password: 'Password123!' },
    });
    bobToken = logBob.data?.token;
    bobId = logBob.data?.user?._id;

    await request('/auth/register', {
      method: 'POST',
      body: { name: 'Charlie Phase9', email: charlieEmail, password: 'Password123!' },
    });
    const logCharlie = await request('/auth/login', {
      method: 'POST',
      body: { email: charlieEmail, password: 'Password123!' },
    });
    charlieToken = logCharlie.data?.token;
    charlieId = logCharlie.data?.user?._id;

    // Create Workspace A (Alice is Owner)
    const wsARes = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: `Phase9 Workspace A ${timestamp}`, description: 'Workspace A for Code Sync' },
    });
    workspaceAId = wsARes.data.workspace._id;

    // Add Bob as MEMBER in Workspace A
    await WorkspaceMember.create({
      workspaceId: workspaceAId,
      userId: bobId,
      role: 'MEMBER',
      joinedAt: new Date(),
    });

    // Create Workspace B (Bob is Owner, Alice & Charlie are not members)
    const wsBRes = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { name: `Phase9 Workspace B ${timestamp}`, description: 'Workspace B for Isolation' },
    });
    workspaceBId = wsBRes.data.workspace._id;

    // Create Files in Workspace A
    const file1Res = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'index.js', type: 'FILE', content: '// Initial index.js content' },
    });
    fileA1Id = file1Res.data.file._id;

    const file2Res = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'app.js', type: 'FILE', content: '// Initial app.js content' },
    });
    fileA2Id = file2Res.data.file._id;

    const folderRes = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'src', type: 'FOLDER' },
    });
    folderAId = folderRes.data.file._id;

    // Create File in Workspace B
    const fileBRes = await request(`/workspaces/${workspaceBId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { name: 'server.js', type: 'FILE', content: '// Workspace B server.js' },
    });
    fileBId = fileBRes.data.file._id;

    console.log(`Workspace A: ${workspaceAId} (Alice, Bob)`);
    console.log(`Workspace B: ${workspaceBId} (Bob)\n`);

    // ==========================================
    // SECTION 1: Socket Authentication & Room Access
    // ==========================================
    console.log('--- SECTION 1: Socket Authentication & Room Access ---');

    const aliceConn = await createTestClient(aliceToken);
    const bobConn = await createTestClient(bobToken);
    const charlieConn = await createTestClient(charlieToken);

    if (!aliceConn.connected || !bobConn.connected || !charlieConn.connected) {
      throw new Error('Failed to connect test socket clients');
    }

    await test('file:code-change rejected if client has not joined the workspace room', async () => {
      const ack = await emitWithAck(aliceConn.client, 'file:code-change', {
        workspaceId: workspaceAId,
        fileId: fileA1Id,
        content: 'console.log("premature");',
      });
      if (ack.success) {
        throw new Error('Server accepted file:code-change before workspace:join');
      }
    });

    // Alice and Bob join Workspace A room
    const joinAlice = await emitWithAck(aliceConn.client, 'workspace:join', { workspaceId: workspaceAId });
    const joinBob = await emitWithAck(bobConn.client, 'workspace:join', { workspaceId: workspaceAId });
    if (!joinAlice.success || !joinBob.success) {
      throw new Error('Failed to join workspace room');
    }

    await test('file:code-change rejected for non-member (Charlie) trying to publish to Workspace A', async () => {
      const ack = await emitWithAck(charlieConn.client, 'file:code-change', {
        workspaceId: workspaceAId,
        fileId: fileA1Id,
        content: 'console.log("hacker");',
      });
      if (ack.success) {
        throw new Error('Server allowed outsider Charlie to emit file:code-change');
      }
    });

    // ==========================================
    // SECTION 2: Payload & File Validation
    // ==========================================
    console.log('\n--- SECTION 2: Payload & File Validation ---');

    await test('file:code-change rejected if target fileId does not exist', async () => {
      const fakeFileId = new mongoose.Types.ObjectId().toString();
      const ack = await emitWithAck(aliceConn.client, 'file:code-change', {
        workspaceId: workspaceAId,
        fileId: fakeFileId,
        content: 'console.log("ghost");',
      });
      if (ack.success) {
        throw new Error('Server accepted nonexistent file ID');
      }
    });

    await test('file:code-change rejected if file belongs to another workspace', async () => {
      // Alice tries to use Workspace B's fileId with Workspace A
      const ack = await emitWithAck(aliceConn.client, 'file:code-change', {
        workspaceId: workspaceAId,
        fileId: fileBId,
        content: 'console.log("cross-workspace");',
      });
      if (ack.success) {
        throw new Error('Server accepted file belonging to another workspace');
      }
    });

    await test('file:code-change rejected if target is a FOLDER instead of FILE', async () => {
      const ack = await emitWithAck(aliceConn.client, 'file:code-change', {
        workspaceId: workspaceAId,
        fileId: folderAId,
        content: 'console.log("folder edit");',
      });
      if (ack.success) {
        throw new Error('Server accepted code change on a FOLDER');
      }
    });

    await test('file:code-change rejected if content is not a string', async () => {
      const ack = await emitWithAck(aliceConn.client, 'file:code-change', {
        workspaceId: workspaceAId,
        fileId: fileA1Id,
        content: { complex: 'object' },
      });
      if (ack.success) {
        throw new Error('Server accepted non-string content');
      }
    });

    await test('file:code-change rejected if content exceeds maximum allowed limit', async () => {
      const ack = await emitWithAck(aliceConn.client, 'file:code-change', {
        workspaceId: workspaceAId,
        fileId: fileA1Id,
        content: 'a'.repeat(500001),
      });
      if (ack.success) {
        throw new Error('Server accepted content > 500KB');
      }
    });

    // ==========================================
    // SECTION 3: Real-Time Code Synchronization & Broadcasting
    // ==========================================
    console.log('\n--- SECTION 3: Real-Time Code Synchronization & Broadcasting ---');

    await test('Alice emits file:code-change -> Bob receives file:code-update with correct payload', async () => {
      const testCode = 'const greeting = "Hello Bob from Alice!";\nconsole.log(greeting);';

      // Set up listener on Bob
      const bobUpdatePromise = waitForEvent(bobConn.client, 'file:code-update');

      // Alice emits code change
      const ack = await emitWithAck(aliceConn.client, 'file:code-change', {
        workspaceId: workspaceAId,
        fileId: fileA1Id,
        content: testCode,
      });

      if (!ack.success || ack.fileId !== fileA1Id.toString()) {
        throw new Error(`Alice ack failed: ${JSON.stringify(ack)}`);
      }

      // Check Bob received the broadcast
      const bobReceived = await bobUpdatePromise;
      if (bobReceived.workspaceId !== workspaceAId.toString()) {
        throw new Error(`Workspace mismatch: expected ${workspaceAId}, got ${bobReceived.workspaceId}`);
      }
      if (bobReceived.fileId !== fileA1Id.toString()) {
        throw new Error(`File ID mismatch: expected ${fileA1Id}, got ${bobReceived.fileId}`);
      }
      if (bobReceived.content !== testCode) {
        throw new Error(`Content mismatch: expected "${testCode}", got "${bobReceived.content}"`);
      }
      if (bobReceived.userId !== aliceId.toString() || bobReceived.userName !== 'Alice Phase9') {
        throw new Error(`Sender identity mismatch: ${JSON.stringify(bobReceived)}`);
      }
      if (!bobReceived.updatedAt) {
        throw new Error('Missing updatedAt ISO timestamp in payload');
      }
    });

    await test('Sender (Alice) is excluded from receiving her own file:code-update broadcast', async () => {
      let aliceReceivedOwn = false;
      const aliceListener = (data) => {
        if (data.fileId === fileA1Id.toString()) {
          aliceReceivedOwn = true;
        }
      };
      aliceConn.client.on('file:code-update', aliceListener);

      await emitWithAck(aliceConn.client, 'file:code-change', {
        workspaceId: workspaceAId,
        fileId: fileA1Id,
        content: '// Alice unique edit',
      });

      await sleep(200);
      aliceConn.client.off('file:code-update', aliceListener);

      if (aliceReceivedOwn) {
        throw new Error('Sender socket received its own broadcast (should be excluded via socket.to)');
      }
    });

    await test('Two-way synchronization: Bob emits file:code-change -> Alice receives file:code-update', async () => {
      const bobsCode = 'function add(a, b) { return a + b; }\nexport default add;';

      const aliceUpdatePromise = waitForEvent(aliceConn.client, 'file:code-update');

      const ack = await emitWithAck(bobConn.client, 'file:code-change', {
        workspaceId: workspaceAId,
        fileId: fileA1Id,
        content: bobsCode,
      });

      if (!ack.success) {
        throw new Error(`Bob ack failed: ${JSON.stringify(ack)}`);
      }

      const aliceReceived = await aliceUpdatePromise;
      if (aliceReceived.content !== bobsCode) {
        throw new Error(`Content mismatch: expected "${bobsCode}", got "${aliceReceived.content}"`);
      }
      if (aliceReceived.userId !== bobId.toString()) {
        throw new Error(`Sender mismatch: expected ${bobId}, got ${aliceReceived.userId}`);
      }
    });

    // ==========================================
    // SECTION 4: Multi-File & Cross-Workspace Isolation
    // ==========================================
    console.log('\n--- SECTION 4: Multi-File & Cross-Workspace Isolation ---');

    await test('Multi-file isolation: changes on fileA2 do not mix with fileA1', async () => {
      const codeForA2 = 'const App = () => <h1>CodeCollab App</h1>;';

      const bobUpdatePromise = waitForEvent(bobConn.client, 'file:code-update');

      await emitWithAck(aliceConn.client, 'file:code-change', {
        workspaceId: workspaceAId,
        fileId: fileA2Id,
        content: codeForA2,
      });

      const update = await bobUpdatePromise;
      if (update.fileId !== fileA2Id.toString()) {
        throw new Error(`Expected fileId ${fileA2Id}, got ${update.fileId}`);
      }
      if (update.content !== codeForA2) {
        throw new Error('Content for fileA2 does not match');
      }
    });

    // Bob joins Workspace B room
    await emitWithAck(bobConn.client, 'workspace:join', { workspaceId: workspaceBId });

    await test('Cross-workspace isolation: code changes in Workspace B never leak to Workspace A', async () => {
      let leakedToAlice = false;
      const aliceListener = (data) => {
        if (data.workspaceId === workspaceBId.toString()) {
          leakedToAlice = true;
        }
      };
      aliceConn.client.on('file:code-update', aliceListener);

      const ack = await emitWithAck(bobConn.client, 'file:code-change', {
        workspaceId: workspaceBId,
        fileId: fileBId,
        content: '// Secret Workspace B code',
      });
      if (!ack.success) throw new Error('Bob failed to emit in Workspace B');

      await sleep(250);
      aliceConn.client.off('file:code-update', aliceListener);

      if (leakedToAlice) {
        throw new Error('Cross-workspace leak: Alice received code update from Workspace B');
      }
    });

    // ==========================================
    // SECTION 5: Reconnection & Manual Save Persistence
    // ==========================================
    console.log('\n--- SECTION 5: Reconnection & Manual Save Persistence ---');

    await test('Manual Save API persists content in MongoDB and preserves baseline', async () => {
      const persistedContent = 'const finalPersistedCode = "Saved to MongoDB!";';

      // Save via REST API (PUT /api/files/:fileId)
      const saveRes = await request(`/files/${fileA1Id}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${aliceToken}` },
        body: { content: persistedContent },
      });

      if (saveRes.status !== 200 || !saveRes.data.file) {
        throw new Error(`Save failed: ${JSON.stringify(saveRes.data)}`);
      }

      // Read directly from DB to verify persistence
      const dbFile = await File.findById(fileA1Id);
      if (!dbFile || dbFile.content !== persistedContent) {
        throw new Error(`MongoDB content mismatch: expected "${persistedContent}", got "${dbFile?.content}"`);
      }
    });

    await test('Reconnecting client can auto-rejoin workspace and resume code synchronization', async () => {
      // Disconnect Bob temporarily
      bobConn.client.disconnect();

      // Create a new client connection for Bob simulating reconnect
      const reconnectedBob = await createTestClient(bobToken);
      if (!reconnectedBob.connected) throw new Error('Bob failed to reconnect');

      // Rejoin workspace room
      const rejoinAck = await emitWithAck(reconnectedBob.client, 'workspace:join', { workspaceId: workspaceAId });
      if (!rejoinAck.success) throw new Error('Failed to rejoin workspace after reconnect');

      // Alice emits new change
      const afterReconnectCode = 'console.log("Sync after reconnect works!");';
      const bobReceivePromise = waitForEvent(reconnectedBob.client, 'file:code-update');

      await emitWithAck(aliceConn.client, 'file:code-change', {
        workspaceId: workspaceAId,
        fileId: fileA1Id,
        content: afterReconnectCode,
      });

      const received = await bobReceivePromise;
      if (received.content !== afterReconnectCode) {
        throw new Error('Reconnected Bob did not receive code update');
      }

      reconnectedBob.client.disconnect();
    });

    // Disconnect clients
    aliceConn.client.disconnect();
    charlieConn.client.disconnect();

    // Clean up test workspace and user entities
    await cleanDb();

  } catch (err) {
    console.error('Fatal test error:', err);
    failed++;
  } finally {
    if (server && server.listening) {
      server.close();
    }
    await mongoose.disconnect();

    console.log('\n======================================================');
    console.log(`   PHASE 9 TESTS COMPLETED: ${passed} PASSED, ${failed} FAILED   `);
    console.log('======================================================\n');

    process.exit(failed > 0 ? 1 : 0);
  }
};

runAllTests();
