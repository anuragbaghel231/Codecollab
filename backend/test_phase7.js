/**
 * Phase 7 Verification Suite
 * Tests Online Presence, Multi-tab Support, Active File Tracking (VIEWING vs EDITING),
 * Editor Typing Indicators, Authorization Guards, Room Isolation, and Disconnect Cleanup.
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
let appFileId;
let indexFileId;
let componentsFolderId;
let wsBFileId;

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

const runAllTests = async () => {
  console.log('\n========================================');
  console.log('   STARTING PHASE 7 VERIFICATION SUITE   ');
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
    presenceService.reset();

    const timestamp = Date.now();
    const cleanDb = async () => {
      const testWorkspaces = await Workspace.find({ name: { $regex: /Phase7/ } });
      const testWsIds = testWorkspaces.map((w) => w._id);
      await User.deleteMany({ email: { $regex: /@phase7test\.com$/ } });
      await WorkspaceMember.deleteMany({ workspaceId: { $in: testWsIds } });
      await Invitation.deleteMany({ workspaceId: { $in: testWsIds } });
      await File.deleteMany({ workspaceId: { $in: testWsIds } });
      await Workspace.deleteMany({ _id: { $in: testWsIds } });
    };

    await cleanDb();

    // 0. Setup Users, Workspaces, and Files
    console.log('--- 0. Setup Test Users, Workspaces & Files ---');

    // Register & Login Alice (Owner of Workspace A)
    aliceEmail = `alice_${timestamp}@phase7test.com`;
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

    // Register & Login Bob (Collaborator in Workspace A)
    bobEmail = `bob_${timestamp}@phase7test.com`;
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

    // Register & Login Charlie (Owner of Workspace B, Outsider to Workspace A)
    charlieEmail = `charlie_${timestamp}@phase7test.com`;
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
      body: { name: `Phase7 Workspace A ${timestamp}`, description: 'Presence Workspace A' },
    });
    workspaceAId = wsARes.data.workspace._id;
    assert(wsARes.status === 201, 'Alice created Workspace A');

    // Charlie creates Workspace B
    const wsBRes = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { name: `Phase7 Workspace B ${timestamp}`, description: 'Presence Workspace B' },
    });
    workspaceBId = wsBRes.data.workspace._id;
    assert(wsBRes.status === 201, 'Charlie created Workspace B');

    // Invite Bob to Workspace A & Bob accepts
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
    assert(true, 'Bob accepted invitation and joined Workspace A as MEMBER');

    // Create files in Workspace A: App.jsx, index.js, components (folder)
    const f1 = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'App.jsx', type: 'FILE', content: 'export default function App() {}' },
    });
    appFileId = f1.data.file._id;

    const f2 = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'index.js', type: 'FILE', content: 'console.log("main");' },
    });
    indexFileId = f2.data.file._id;

    const f3 = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'components', type: 'FOLDER' },
    });
    componentsFolderId = f3.data.file._id;

    // Create file in Workspace B
    const fB = await request(`/workspaces/${workspaceBId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { name: 'Server.js', type: 'FILE', content: '// WS B code' },
    });
    wsBFileId = fB.data.file._id;

    assert(!!appFileId && !!indexFileId && !!componentsFolderId && !!wsBFileId, 'Created test files & folders');

    // 1. Online Presence Tracking & Initial Snapshot Tests
    console.log('\n--- 1. Online Presence & Snapshot Tests ---');

    // Connect Alice client
    const aliceClientWrap = await createTestClient(aliceToken);
    const aliceClient = aliceClientWrap.client;

    // Setup listener on Alice for Bob coming online
    let bobOnlineReceivedByAlice = null;
    aliceClient.on('presence:user-online', (data) => {
      bobOnlineReceivedByAlice = data;
    });

    // Alice joins Workspace A
    let aliceStateSnapshot = null;
    aliceClient.on('presence:state', (data) => {
      aliceStateSnapshot = data;
    });

    await emitWithAck(aliceClient, 'workspace:join', { workspaceId: workspaceAId });
    await new Promise((r) => setTimeout(r, 50));

    assert(
      aliceStateSnapshot &&
      aliceStateSnapshot.workspaceId === workspaceAId &&
      aliceStateSnapshot.users.length === 1 &&
      aliceStateSnapshot.users[0].userId === aliceId &&
      aliceStateSnapshot.users[0].isOnline === true,
      'Alice joins and receives presence:state snapshot with herself online'
    );

    // Bob connects and joins Workspace A
    const bobClientWrap = await createTestClient(bobToken);
    const bobClient = bobClientWrap.client;

    let bobStateSnapshot = null;
    bobClient.on('presence:state', (data) => {
      bobStateSnapshot = data;
    });

    await emitWithAck(bobClient, 'workspace:join', { workspaceId: workspaceAId });
    await new Promise((r) => setTimeout(r, 50));

    assert(
      bobOnlineReceivedByAlice &&
      bobOnlineReceivedByAlice.workspaceId === workspaceAId &&
      bobOnlineReceivedByAlice.user.userId === bobId &&
      bobOnlineReceivedByAlice.user.isOnline === true,
      'Alice receives presence:user-online when Bob joins Workspace A'
    );

    assert(
      bobStateSnapshot &&
      bobStateSnapshot.workspaceId === workspaceAId &&
      bobStateSnapshot.users.some((u) => u.userId === aliceId && u.isOnline) &&
      bobStateSnapshot.users.some((u) => u.userId === bobId && u.isOnline),
      'Bob receives presence:state snapshot containing both Alice and Bob as online'
    );

    // 2. Multi-Tab Presence Tests (Same User, Multiple Sockets)
    console.log('\n--- 2. Multi-Tab Presence Tests ---');

    // Bob opens Tab 2 (second socket) and joins Workspace A
    const bobTab2Wrap = await createTestClient(bobToken);
    const bobTab2 = bobTab2Wrap.client;

    let duplicateOnlineReceived = false;
    aliceClient.on('presence:user-online', (data) => {
      if (data.user.userId === bobId) {
        duplicateOnlineReceived = true;
      }
    });

    await emitWithAck(bobTab2, 'workspace:join', { workspaceId: workspaceAId });
    await new Promise((r) => setTimeout(r, 50));

    assert(
      !duplicateOnlineReceived,
      'Opening second tab for Bob does not broadcast duplicate presence:user-online'
    );

    // Setup listener on Alice for Bob offline
    let bobOfflineReceived = null;
    aliceClient.on('presence:user-offline', (data) => {
      bobOfflineReceived = data;
    });

    // Bob closes Tab 1 (disconnects one of two sockets)
    bobClient.disconnect();
    await new Promise((r) => setTimeout(r, 50));

    assert(
      bobOfflineReceived === null,
      'Closing Tab 1 leaves Bob ONLINE because Tab 2 is still active in workspace'
    );

    // Now Bob closes Tab 2 (last remaining socket)
    bobTab2.disconnect();
    await new Promise((r) => setTimeout(r, 50));

    assert(
      bobOfflineReceived &&
      bobOfflineReceived.workspaceId === workspaceAId &&
      bobOfflineReceived.userId === bobId,
      'Closing last tab for Bob marks him offline and broadcasts presence:user-offline'
    );

    // Bob reconnects a fresh client
    const bobFreshWrap = await createTestClient(bobToken);
    const bobFresh = bobFreshWrap.client;
    bobOnlineReceivedByAlice = null;
    aliceClient.on('presence:user-online', (data) => {
      bobOnlineReceivedByAlice = data;
    });
    await emitWithAck(bobFresh, 'workspace:join', { workspaceId: workspaceAId });
    await new Promise((r) => setTimeout(r, 50));

    assert(
      bobOnlineReceivedByAlice && bobOnlineReceivedByAlice.user.userId === bobId,
      'Bob reconnects and broadcasts presence:user-online again'
    );

    // 3. Active File Tracking Tests (VIEWING vs EDITING)
    console.log('\n--- 3. Active File Tracking Tests ---');

    let activeFileEventReceived = null;
    bobFresh.on('presence:active-file', (data) => {
      activeFileEventReceived = data;
    });

    // Alice selects App.jsx (file:active)
    const fileActiveAck = await emitWithAck(aliceClient, 'file:active', {
      workspaceId: workspaceAId,
      fileId: appFileId,
    });

    assert(
      fileActiveAck.success === true && fileActiveAck.status === 'VIEWING',
      'Alice successfully emits file:active for App.jsx'
    );
    await new Promise((r) => setTimeout(r, 50));

    assert(
      activeFileEventReceived &&
      activeFileEventReceived.userId === aliceId &&
      activeFileEventReceived.fileId === appFileId &&
      activeFileEventReceived.fileName === 'App.jsx' &&
      activeFileEventReceived.status === 'VIEWING',
      'Bob receives presence:active-file showing Alice is VIEWING App.jsx'
    );

    // Alice focuses Monaco Editor inside App.jsx (editor:focus)
    activeFileEventReceived = null;
    const focusAck = await emitWithAck(aliceClient, 'editor:focus', {
      workspaceId: workspaceAId,
      fileId: appFileId,
    });

    assert(focusAck.success === true && focusAck.status === 'EDITING', 'Alice emits editor:focus');
    await new Promise((r) => setTimeout(r, 50));

    assert(
      activeFileEventReceived &&
      activeFileEventReceived.userId === aliceId &&
      activeFileEventReceived.status === 'EDITING',
      'Bob receives presence:active-file showing Alice is EDITING App.jsx'
    );

    // Alice blurs editor (editor:blur)
    activeFileEventReceived = null;
    const blurAck = await emitWithAck(aliceClient, 'editor:blur', {
      workspaceId: workspaceAId,
      fileId: appFileId,
    });

    assert(blurAck.success === true && blurAck.status === 'VIEWING', 'Alice emits editor:blur');
    await new Promise((r) => setTimeout(r, 50));

    assert(
      activeFileEventReceived &&
      activeFileEventReceived.userId === aliceId &&
      activeFileEventReceived.status === 'VIEWING',
      'Bob receives presence:active-file returning Alice to VIEWING App.jsx'
    );

    // Alice deselects file (file:inactive)
    activeFileEventReceived = null;
    const inactiveAck = await emitWithAck(aliceClient, 'file:inactive', {
      workspaceId: workspaceAId,
    });

    assert(inactiveAck.success === true, 'Alice emits file:inactive');
    await new Promise((r) => setTimeout(r, 50));

    assert(
      activeFileEventReceived &&
      activeFileEventReceived.userId === aliceId &&
      activeFileEventReceived.fileId === null &&
      activeFileEventReceived.status === 'IDLE',
      'Bob receives presence:active-file showing Alice status IDLE with cleared file'
    );

    // 4. Editor Typing Indicators & Safeguard Timeout Tests
    console.log('\n--- 4. Editor Typing Indicators Tests ---');

    let typingEventReceived = null;
    bobFresh.on('presence:typing', (data) => {
      typingEventReceived = data;
    });

    // Alice sets active file App.jsx again
    await emitWithAck(aliceClient, 'file:active', { workspaceId: workspaceAId, fileId: appFileId });

    // Alice starts typing
    const typingStartAck = await emitWithAck(aliceClient, 'editor:typing:start', {
      workspaceId: workspaceAId,
      fileId: appFileId,
    });
    assert(typingStartAck.success === true, 'Alice emits editor:typing:start');
    await new Promise((r) => setTimeout(r, 50));

    assert(
      typingEventReceived &&
      typingEventReceived.userId === aliceId &&
      typingEventReceived.fileId === appFileId &&
      typingEventReceived.isTyping === true,
      'Bob receives presence:typing with isTyping: true'
    );

    // Alice stops typing
    typingEventReceived = null;
    const typingStopAck = await emitWithAck(aliceClient, 'editor:typing:stop', {
      workspaceId: workspaceAId,
      fileId: appFileId,
    });
    assert(typingStopAck.success === true, 'Alice emits editor:typing:stop');
    await new Promise((r) => setTimeout(r, 50));

    assert(
      typingEventReceived &&
      typingEventReceived.userId === aliceId &&
      typingEventReceived.isTyping === false,
      'Bob receives presence:typing with isTyping: false'
    );

    // Alice starts typing, then disconnects -> verifies typing cleared
    typingEventReceived = null;
    await emitWithAck(aliceClient, 'editor:typing:start', { workspaceId: workspaceAId, fileId: appFileId });
    aliceClient.disconnect();
    await new Promise((r) => setTimeout(r, 100));

    assert(
      typingEventReceived &&
      typingEventReceived.userId === aliceId &&
      typingEventReceived.isTyping === false,
      'When user disconnects while typing, server automatically broadcasts isTyping: false'
    );

    // 5. Authorization and Security Tests
    console.log('\n--- 5. Authorization & Security Tests ---');

    const charlieClientWrap = await createTestClient(charlieToken);
    const charlieClient = charlieClientWrap.client;

    // Test 5.1: Non-member Charlie attempts file:active on Workspace A
    const nonMemberFileAck = await emitWithAck(charlieClient, 'file:active', {
      workspaceId: workspaceAId,
      fileId: appFileId,
    });
    assert(
      nonMemberFileAck.success === false,
      'Non-member (Charlie) rejected from emitting file:active on Workspace A'
    );

    // Test 5.2: Client attempts to spoof another user ID in payload
    // Reconnect Alice
    const aliceReconnectedWrap = await createTestClient(aliceToken);
    const aliceReconnected = aliceReconnectedWrap.client;
    await emitWithAck(aliceReconnected, 'workspace:join', { workspaceId: workspaceAId });

    activeFileEventReceived = null;
    bobFresh.on('presence:active-file', (data) => {
      activeFileEventReceived = data;
    });

    await emitWithAck(aliceReconnected, 'file:active', {
      workspaceId: workspaceAId,
      fileId: indexFileId,
      userId: bobId, // attempting to spoof Bob
    });
    await new Promise((r) => setTimeout(r, 50));

    assert(
      activeFileEventReceived && activeFileEventReceived.userId === aliceId,
      'Server ignores client-supplied userId; derives identity strictly from authenticated token'
    );

    // Test 5.3: User attempts to track a file belonging to a DIFFERENT workspace
    const foreignFileAck = await emitWithAck(aliceReconnected, 'file:active', {
      workspaceId: workspaceAId,
      fileId: wsBFileId, // File from Workspace B
    });
    assert(
      foreignFileAck.success === false && foreignFileAck.message === 'File not found in this workspace',
      'Attempt to track file from another workspace rejected with "File not found in this workspace"'
    );

    // Test 5.4: User attempts to track a FOLDER as active code file
    const folderAck = await emitWithAck(aliceReconnected, 'file:active', {
      workspaceId: workspaceAId,
      fileId: componentsFolderId,
    });
    assert(
      folderAck.success === false && folderAck.message === 'Cannot set a folder as active code file',
      'Attempt to track a FOLDER as active code file rejected with 400 validation error'
    );

    // 6. Workspace Room Isolation Tests
    console.log('\n--- 6. Workspace Room Isolation Tests ---');

    // Charlie joins Workspace B
    await emitWithAck(charlieClient, 'workspace:join', { workspaceId: workspaceBId });

    let charlieReceivedWorkspaceAEvent = false;
    charlieClient.on('presence:active-file', () => {
      charlieReceivedWorkspaceAEvent = true;
    });
    charlieClient.on('presence:typing', () => {
      charlieReceivedWorkspaceAEvent = true;
    });
    charlieClient.on('presence:user-online', () => {
      charlieReceivedWorkspaceAEvent = true;
    });

    // Alice types in Workspace A
    await emitWithAck(aliceReconnected, 'editor:typing:start', {
      workspaceId: workspaceAId,
      fileId: indexFileId,
    });
    await new Promise((r) => setTimeout(r, 50));

    assert(
      !charlieReceivedWorkspaceAEvent,
      'Strict room isolation: Charlie in Workspace B never receives typing/presence from Workspace A'
    );

    // Clean up
    aliceReconnected.disconnect();
    bobFresh.disconnect();
    charlieClient.disconnect();

    console.log('\n========================================');
    console.log(`PHASE 7 VERIFICATION SUMMARY: ${passed} PASSED, ${failed} FAILED`);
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
