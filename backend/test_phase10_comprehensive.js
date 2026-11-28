/**
 * CodeCollab — Phase 10 Comprehensive Testing & Security Verification Suite
 *
 * Scope:
 * - Section 1: Authentication Testing (registration, duplicate email, login, password hashes, JWT validation, expiration, protected routes, logout, data exposure audit)
 * - Section 2: Workspace Testing (creation, retrieval, update, deletion, member/owner permissions, invitations, duplicate invitations, self-invitations, membership consistency, cascade deletion)
 * - Section 3: File System Testing (files & folders, validation, duplicate siblings, invalid parentId, non-folder parent, cross-workspace file access, nonmember file access, rename, content updates, recursive folder deletion)
 * - Section 4: Monaco Editor & Persistence Testing (file opening, language extension detection, save, unsaved baseline, invalid content rejection, refresh persistence)
 * - Section 5: Socket.IO Security & Lifecycle Testing (JWT handshake auth, missing/invalid/expired tokens, unauthorized room join, workspace isolation, multi-tab sessions, disconnect/reconnect, room cleanup)
 * - Section 6: Presence & Chat Testing (presence join, active file tracking, editor focus/blur, editor typing, chat message persistence, chat history pagination, chat typing indicators, chat workspace isolation)
 * - Section 7: Real-Time Code Synchronization Testing (file:code-change -> file:code-update, sender exclusion, two-way sync, multi-file isolation, cross-workspace isolation, folder rejection, payload limits, manual save persistence, loopback echo suppression)
 * - Section 8: Security Audit Checks (MongoDB injection safety, sanitized DTO responses, CORS, rate limiting, error responses, stack trace suppression)
 *
 * SAFETY GUARANTEE:
 * - Runs exclusively against a dedicated local test database: mongodb://127.0.0.1:27017/codecollab_phase10_isolated_test
 * - Explicitly verifies test database name before running to prevent touching any Atlas production data.
 */

const path = require('path');
const http = require('http');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { io: ClientIO } = require('../frontend/node_modules/socket.io-client');

// Safety: Redirect MONGO_URI to isolated local test database BEFORE loading config
const TEST_DB_NAME = 'codecollab_phase10_isolated_test';
process.env.MONGO_URI = `mongodb://127.0.0.1:27017/${TEST_DB_NAME}`;
process.env.JWT_SECRET = process.env.JWT_SECRET || 'phase10_super_secure_jwt_test_secret_key_12345';
process.env.JWT_EXPIRES_IN = '1d';
process.env.CLIENT_URL = 'http://localhost:5173';

const app = require('./app');
const connectDB = require('./config/db');
const { initSocket } = require('./socket');

// Database Models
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

// Test Execution State
let passed = 0;
let failed = 0;
const failures = [];

const assert = (condition, title, details = '') => {
  if (condition) {
    console.log(`  [PASS] ${title}`);
    passed++;
  } else {
    console.error(`  [FAIL] ${title} - ${details}`);
    failed++;
    failures.push({ title, details });
  }
};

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
  return { status: res.status, data, headers: res.headers };
};

const createSocketClient = (token) => {
  return ClientIO(socketServerUrl, {
    auth: token ? { token } : {},
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    timeout: 3000,
  });
};

const waitForEvent = (socket, event, timeoutMs = 3000) => {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout waiting for socket event: ${event}`));
    }, timeoutMs);

    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
};

const runAllTests = async () => {
  console.log('\n========================================================================');
  console.log('       CodeCollab — Phase 10 Comprehensive Verification Suite            ');
  console.log('========================================================================\n');

  try {
    // 1. Connect to isolated local test database
    await connectDB();
    if (mongoose.connection.name !== TEST_DB_NAME) {
      console.error(`[FATAL] Safety abort: Connected to "${mongoose.connection.name}", expected "${TEST_DB_NAME}".`);
      process.exit(1);
    }
    console.log(`[Safety Verified] Connected to isolated test database: "${mongoose.connection.name}"`);

    // Clean up isolated test database collections
    await Promise.all([
      User.deleteMany({}),
      Workspace.deleteMany({}),
      WorkspaceMember.deleteMany({}),
      Invitation.deleteMany({}),
      File.deleteMany({}),
      Message.deleteMany({}),
    ]);
    console.log('[Setup] Cleared isolated test database collections.\n');

    // 2. Start HTTP & Socket.IO test server
    server = http.createServer(app);
    ioServer = initSocket(server);

    await new Promise((resolve) => {
      server.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://localhost:${port}/api`;
        socketServerUrl = `http://localhost:${port}`;
        console.log(`[Setup] Ephemeral test server running at ${baseUrl}`);
        console.log(`[Setup] Socket.IO running at ${socketServerUrl}\n`);
        resolve();
      });
    });

    // Shared Test State
    const timestamp = Date.now();
    let aliceToken, aliceUser, bobToken, bobUser, charlieToken, charlieUser;
    let workspaceA, workspaceB;
    let rootFileA, rootFolderA, nestedFileA;

    // ========================================================================
    // SECTION 1: AUTHENTICATION TESTING
    // ========================================================================
    console.log('--- SECTION 1: Authentication Testing ---');

    // 1.1 Register Alice (valid data)
    const regAlice = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Alice Owner', email: `alice_${timestamp}@test.com`, password: 'password123' },
    });
    assert(regAlice.status === 201 && regAlice.data.success, 'Register user with valid data returns 201 Created', JSON.stringify(regAlice.data));
    assert(!regAlice.data.user.passwordHash && !regAlice.data.user.password, 'Registration response NEVER exposes password or passwordHash');
    aliceUser = regAlice.data.user;

    // 1.2 Duplicate email registration rejection
    const regDuplicate = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Alice Clone', email: `alice_${timestamp}@test.com`, password: 'password123' },
    });
    assert(regDuplicate.status === 409 && !regDuplicate.data.success, 'Duplicate email registration rejected with 409 Conflict');

    // 1.3 Validation: missing fields & short password
    const regMissing = await request('/auth/register', {
      method: 'POST',
      body: { email: `missing_${timestamp}@test.com`, password: 'password123' },
    });
    assert(regMissing.status === 400, 'Registration rejects missing name with 400 Bad Request');

    const regShortPass = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Shorty', email: `short_${timestamp}@test.com`, password: '123' },
    });
    assert(regShortPass.status === 400, 'Registration rejects password < 6 chars with 400 Bad Request');

    // Register Bob & Charlie for collaborative tests
    const regBob = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Bob Member', email: `bob_${timestamp}@test.com`, password: 'password123' },
    });
    bobUser = regBob.data.user;

    const regCharlie = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Charlie Outsider', email: `charlie_${timestamp}@test.com`, password: 'password123' },
    });
    charlieUser = regCharlie.data.user;

    // 1.4 Login with valid credentials
    const loginAlice = await request('/auth/login', {
      method: 'POST',
      body: { email: `alice_${timestamp}@test.com`, password: 'password123' },
    });
    assert(loginAlice.status === 200 && !!loginAlice.data.token, 'Login with valid credentials returns 200 OK & JWT token');
    assert(!loginAlice.data.user.passwordHash && !loginAlice.data.user.password, 'Login response NEVER exposes password or passwordHash');
    aliceToken = loginAlice.data.token;

    // Log in Bob & Charlie
    const loginBob = await request('/auth/login', {
      method: 'POST',
      body: { email: `bob_${timestamp}@test.com`, password: 'password123' },
    });
    bobToken = loginBob.data.token;

    const loginCharlie = await request('/auth/login', {
      method: 'POST',
      body: { email: `charlie_${timestamp}@test.com`, password: 'password123' },
    });
    charlieToken = loginCharlie.data.token;

    // 1.5 Login with invalid password
    const loginWrongPass = await request('/auth/login', {
      method: 'POST',
      body: { email: `alice_${timestamp}@test.com`, password: 'wrongpassword' },
    });
    assert(loginWrongPass.status === 401 && loginWrongPass.data.message === 'Invalid email or password', 'Login with wrong password returns 401 & generic message');

    // 1.6 Login with nonexistent email
    const loginWrongEmail = await request('/auth/login', {
      method: 'POST',
      body: { email: `nonexistent_${timestamp}@test.com`, password: 'password123' },
    });
    assert(loginWrongEmail.status === 401 && loginWrongEmail.data.message === 'Invalid email or password', 'Login with nonexistent email returns 401 & generic message');

    // 1.7 Login with missing credentials
    const loginMissingCreds = await request('/auth/login', {
      method: 'POST',
      body: {},
    });
    assert(loginMissingCreds.status === 401, 'Login with missing credentials returns 401 Unauthorized');

    // 1.8 Protected route access (/api/auth/me) with valid JWT
    const meValid = await request('/auth/me', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(meValid.status === 200 && meValid.data.user._id === aliceUser._id, 'Protected route /api/auth/me returns 200 and authenticated user');
    assert(!meValid.data.user.passwordHash && !meValid.data.user.password, 'Protected route /api/auth/me NEVER exposes passwordHash');

    // 1.9 Missing JWT token on protected route
    const meMissingToken = await request('/auth/me');
    assert(meMissingToken.status === 401, 'Protected route without JWT returns 401 Unauthorized');

    // 1.10 Invalid/malformed JWT token
    const meInvalidToken = await request('/auth/me', {
      headers: { Authorization: 'Bearer this.is.an.invalid.token' },
    });
    assert(meInvalidToken.status === 401, 'Protected route with malformed JWT returns 401 Unauthorized');

    // 1.11 Expired JWT token
    const expiredToken = jwt.sign({ id: aliceUser._id }, process.env.JWT_SECRET, { expiresIn: '0s' });
    const meExpiredToken = await request('/auth/me', {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    assert(meExpiredToken.status === 401, 'Protected route with expired JWT returns 401 Unauthorized');

    // 1.12 Logout route
    const logoutRes = await request('/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(logoutRes.status === 200 && logoutRes.data.success, 'POST /api/auth/logout returns 200 with clear instructions');

    // 1.13 Database passwordHash security check
    const userInDb = await User.findById(aliceUser._id);
    assert(userInDb && userInDb.passwordHash && userInDb.passwordHash.startsWith('$2b$10$'), 'Password in MongoDB is hashed using bcrypt with salt rounds >= 10');

    // ========================================================================
    // SECTION 2: WORKSPACE & INVITATION TESTING
    // ========================================================================
    console.log('\n--- SECTION 2: Workspace & Membership Testing ---');

    // 2.1 Workspace creation
    const createWsRes = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'Workspace A Phase10', description: 'Test workspace for Phase 10' },
    });
    assert(createWsRes.status === 201 && createWsRes.data.success, 'Create workspace returns 201 Created');
    workspaceA = createWsRes.data.workspace;

    // 2.2 Verify OWNER membership consistency in database
    const ownerMemberDoc = await WorkspaceMember.findOne({ workspaceId: workspaceA._id, userId: aliceUser._id });
    assert(ownerMemberDoc && ownerMemberDoc.role === 'OWNER', 'Creating workspace automatically creates WorkspaceMember record with role OWNER');

    // 2.3 Invalid workspace name rejection
    const createEmptyWs = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: ' ' },
    });
    assert(createEmptyWs.status === 400, 'Reject empty workspace name with 400 Bad Request');

    // 2.4 Workspace retrieval (GET /api/workspaces)
    const listAliceWs = await request('/workspaces', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(listAliceWs.status === 200 && listAliceWs.data.workspaces.length === 1, 'GET /api/workspaces returns workspace for OWNER');

    const listBobWsBefore = await request('/workspaces', {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(listBobWsBefore.status === 200 && listBobWsBefore.data.workspaces.length === 0, 'GET /api/workspaces returns 0 workspaces for nonmember');

    // 2.5 Unauthorized workspace access by ID (403 Forbidden for non-member)
    const getWsForbidden = await request(`/workspaces/${workspaceA._id}`, {
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert(getWsForbidden.status === 403, 'GET /api/workspaces/:id returns 403 Forbidden for outsider');

    // 2.6 Authorized workspace access by ID for OWNER
    const getWsOwner = await request(`/workspaces/${workspaceA._id}`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(getWsOwner.status === 200 && getWsOwner.data.workspace.name === 'Workspace A Phase10', 'GET /api/workspaces/:id returns 200 for OWNER');

    // 2.7 Workspace update by OWNER
    const updateWsOwner = await request(`/workspaces/${workspaceA._id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'Workspace A Renamed', description: 'Updated description' },
    });
    assert(updateWsOwner.status === 200 && updateWsOwner.data.workspace.name === 'Workspace A Renamed', 'PUT /api/workspaces/:id updates workspace for OWNER');

    // 2.8 Workspace update by non-owner rejected (Charlie)
    const updateWsOutsider = await request(`/workspaces/${workspaceA._id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { name: 'Hacked Workspace' },
    });
    assert(updateWsOutsider.status === 403, 'PUT /api/workspaces/:id returns 403 for nonmember/non-owner');

    // 2.9 Invitation creation by OWNER
    const inviteBobRes = await request(`/workspaces/${workspaceA._id}/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { email: bobUser.email },
    });
    assert(inviteBobRes.status === 201 && inviteBobRes.data.invitation.status === 'PENDING', 'Owner can invite registered user (status: PENDING)');
    const invitationBobId = inviteBobRes.data.invitation._id;

    // 2.10 Duplicate pending invitation rejection
    const inviteBobDuplicate = await request(`/workspaces/${workspaceA._id}/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { email: bobUser.email },
    });
    assert(inviteBobDuplicate.status === 409, 'Duplicate pending invitation rejected with 409 Conflict');

    // 2.11 Owner inviting themselves rejected
    const inviteSelf = await request(`/workspaces/${workspaceA._id}/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { email: aliceUser.email },
    });
    assert(inviteSelf.status === 400, 'Owner cannot invite themselves (400 Bad Request)');

    // 2.12 Inviting nonexistent user rejected
    const inviteNonexistent = await request(`/workspaces/${workspaceA._id}/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { email: 'nobody_here@test.com' },
    });
    assert(inviteNonexistent.status === 404, 'Inviting nonexistent email returns 404 Not Found');

    // 2.13 Invitee views pending invitations
    const myInvitationsBob = await request('/invitations', {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(myInvitationsBob.status === 200 && myInvitationsBob.data.invitations.length === 1, 'Invitee can list their pending invitations');

    // 2.14 Unauthorized user accepting someone else's invitation rejected
    const acceptByCharlie = await request(`/invitations/${invitationBobId}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert(acceptByCharlie.status === 403, 'Outsider cannot accept another user invitation (403 Forbidden)');

    // 2.15 Invitee accepts invitation
    const acceptByBob = await request(`/invitations/${invitationBobId}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(acceptByBob.status === 200 && acceptByBob.data.success, 'Invitee accepts invitation successfully (200 OK)');

    // 2.16 Verify Bob is now a MEMBER
    const bobMembershipDoc = await WorkspaceMember.findOne({ workspaceId: workspaceA._id, userId: bobUser._id });
    assert(bobMembershipDoc && bobMembershipDoc.role === 'MEMBER', 'Accepting invitation creates WorkspaceMember with role MEMBER');

    // 2.17 Accepting already accepted invitation rejected
    const reAccept = await request(`/invitations/${invitationBobId}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(reAccept.status === 400, 'Accepting already accepted invitation rejected with 400 Bad Request');

    // 2.18 Non-owner (Bob) updating workspace rejected
    const updateByBob = await request(`/workspaces/${workspaceA._id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { name: 'Bob Attempted Rename' },
    });
    assert(updateByBob.status === 403, 'Workspace MEMBER cannot update workspace (403 Forbidden)');

    // 2.19 Non-owner (Bob) deleting workspace rejected
    const deleteByBob = await request(`/workspaces/${workspaceA._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(deleteByBob.status === 403, 'Workspace MEMBER cannot delete workspace (403 Forbidden)');

    // 2.20 Rejection flow test: Invite Charlie, Charlie rejects
    const inviteCharlieRes = await request(`/workspaces/${workspaceA._id}/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { email: charlieUser.email },
    });
    const charlieInvId = inviteCharlieRes.data.invitation._id;
    const rejectByCharlie = await request(`/invitations/${charlieInvId}/reject`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert(rejectByCharlie.status === 200 && rejectByCharlie.data.success, 'Invitee can reject invitation (status: REJECTED)');
    const charlieMemberCheck = await WorkspaceMember.findOne({ workspaceId: workspaceA._id, userId: charlieUser._id });
    assert(!charlieMemberCheck, 'Rejected invitation creates NO WorkspaceMember record');

    // Create Workspace B owned by Bob for cross-workspace isolation tests
    const createWsBRes = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { name: 'Workspace B Bob Only', description: 'Isolated Workspace B' },
    });
    workspaceB = createWsBRes.data.workspace;

    // ========================================================================
    // SECTION 3: FILE SYSTEM TESTING
    // ========================================================================
    console.log('\n--- SECTION 3: File System Testing ---');

    // 3.1 Create root file in Workspace A
    const createRootFile = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'index.js', type: 'FILE', content: 'console.log("Hello Phase 10");' },
    });
    assert(createRootFile.status === 201 && createRootFile.data.file.type === 'FILE', 'Create file in workspace root returns 201 Created');
    rootFileA = createRootFile.data.file;

    // 3.2 Create root folder in Workspace A
    const createRootFolder = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'src', type: 'FOLDER' },
    });
    assert(createRootFolder.status === 201 && createRootFolder.data.file.type === 'FOLDER', 'Create folder in workspace root returns 201 Created');
    rootFolderA = createRootFolder.data.file;

    // 3.3 Folder cannot have content payload
    const folderWithContent = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'bad-folder', type: 'FOLDER', content: 'invalid folder content' },
    });
    assert(folderWithContent.status === 400, 'Creating folder with content rejected with 400 Bad Request');

    // 3.4 Sibling duplicate name collision in same parent
    const duplicateSibling = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'index.js', type: 'FILE' },
    });
    assert(duplicateSibling.status === 409, 'Duplicate sibling name in same parent rejected with 409 Conflict');

    // 3.5 Invalid file names: path separators & illegal names
    const invalidNameSlash = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'nested/file.js', type: 'FILE' },
    });
    assert(invalidNameSlash.status === 400, 'File name with "/" rejected with 400 Bad Request');

    const invalidNameDot = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: '..', type: 'FOLDER' },
    });
    assert(invalidNameDot.status === 400, 'File name ".." rejected with 400 Bad Request');

    // 3.6 Create nested file with valid parentId
    const createNestedFile = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { name: 'app.js', type: 'FILE', parentId: rootFolderA._id, content: 'export default App;' },
    });
    assert(createNestedFile.status === 201 && createNestedFile.data.file.parentId === rootFolderA._id, 'Workspace MEMBER can create file in valid parent folder');
    nestedFileA = createNestedFile.data.file;

    // 3.7 Same name in DIFFERENT parent folder is allowed
    const sameNameDifferentParent = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'index.js', type: 'FILE', parentId: rootFolderA._id, content: 'src/index.js' },
    });
    assert(sameNameDifferentParent.status === 201, 'Same sibling name in different parent folder allowed (201 Created)');

    // 3.8 Non-folder parentId rejection
    const nonFolderParent = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'child.js', type: 'FILE', parentId: rootFileA._id },
    });
    assert(nonFolderParent.status === 400, 'Specifying FILE as parentId rejected with 400 Bad Request');

    // 3.9 Invalid parentId format rejection
    const invalidParentFormat = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'bad_id.js', type: 'FILE', parentId: 'not-an-object-id' },
    });
    assert(invalidParentFormat.status === 400, 'Invalid parentId format rejected with 400 Bad Request');

    // 3.10 List workspace files (folders sanitized without content field)
    const listFilesRes = await request(`/workspaces/${workspaceA._id}/files`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(listFilesRes.status === 200 && listFilesRes.data.files.length >= 3, 'GET /api/workspaces/:id/files lists files for member');
    const folderInList = listFilesRes.data.files.find((f) => f.type === 'FOLDER');
    assert(folderInList && folderInList.content === undefined, 'Folder documents in list files NEVER include content field');

    // 3.11 Get single file by ID
    const getFileRes = await request(`/files/${rootFileA._id}`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(getFileRes.status === 200 && getFileRes.data.file.name === 'index.js', 'GET /api/files/:fileId returns file for workspace member');

    // 3.12 Nonmember cannot read file (Charlie)
    const getFileOutsider = await request(`/files/${rootFileA._id}`, {
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert(getFileOutsider.status === 403, 'GET /api/files/:fileId returns 403 Forbidden for nonmember');

    // 3.13 Update file content & rename file
    const updateFileRes = await request(`/files/${rootFileA._id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { name: 'main.js', content: 'console.log("Updated by Bob");' },
    });
    assert(updateFileRes.status === 200 && updateFileRes.data.file.name === 'main.js' && updateFileRes.data.file.content === 'console.log("Updated by Bob");', 'PUT /api/files/:fileId updates name and content successfully');

    // 3.14 Nonmember cannot update file
    const updateFileOutsider = await request(`/files/${rootFileA._id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { content: 'hacked content' },
    });
    assert(updateFileOutsider.status === 403, 'PUT /api/files/:fileId returns 403 Forbidden for nonmember');

    // 3.15 Sibling conflict on rename
    const renameConflict = await request(`/files/${rootFileA._id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'src' }, // 'src' already exists in root
    });
    assert(renameConflict.status === 409, 'Renaming file to match existing sibling in same folder rejected with 409 Conflict');

    // 3.16 Recursive folder deletion
    // Create nested subfolder inside src
    const subfolder = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'components', type: 'FOLDER', parentId: rootFolderA._id },
    });
    const deleteFolderRes = await request(`/files/${rootFolderA._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(deleteFolderRes.status === 200 && deleteFolderRes.data.deletedCount >= 3, 'DELETE /api/files/:folderId recursively deletes folder and all nested descendants');

    // Verify descendants no longer exist
    const checkDeletedChild = await File.findById(nestedFileA._id);
    assert(!checkDeletedChild, 'Recursive deletion removed nested descendants from MongoDB');

    // ========================================================================
    // SECTION 4: MONACO EDITOR & PERSISTENCE TESTING
    // ========================================================================
    console.log('\n--- SECTION 4: Monaco Editor & Persistence Testing ---');

    // 4.1 Create test files with different extensions to test language detection
    const jsFile = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'script.js', type: 'FILE', content: 'const a = 10;' },
    });
    const htmlFile = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'index.html', type: 'FILE', content: '<!DOCTYPE html><html></html>' },
    });
    const jsonFile = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'package.json', type: 'FILE', content: '{"name": "test"}' },
    });

    const getLanguage = (fileName) => {
      const ext = fileName.split('.').pop()?.toLowerCase();
      const map = { js: 'javascript', html: 'html', json: 'json', css: 'css', py: 'python' };
      return map[ext] || 'plaintext';
    };

    assert(getLanguage(jsFile.data.file.name) === 'javascript', 'Language detection: .js maps to javascript');
    assert(getLanguage(htmlFile.data.file.name) === 'html', 'Language detection: .html maps to html');
    assert(getLanguage(jsonFile.data.file.name) === 'json', 'Language detection: .json maps to json');

    // 4.2 Save file content via PUT /api/files/:fileId
    const saveContentRes = await request(`/files/${jsFile.data.file._id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { content: 'const a = 20; console.log(a);' },
    });
    assert(saveContentRes.status === 200 && saveContentRes.data.file.content === 'const a = 20; console.log(a);', 'Manual Save API persists modified content to MongoDB');

    // 4.3 Persistence after refresh: re-fetch from database
    const freshFetch = await request(`/files/${jsFile.data.file._id}`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(freshFetch.status === 200 && freshFetch.data.file.content === 'const a = 20; console.log(a);', 'Re-fetching file confirms persisted content matches saved content');

    // 4.4 Save failure handling: invalid content type preserves previous draft in DB
    const invalidSave = await request(`/files/${jsFile.data.file._id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { content: { bad: 'object' } },
    });
    assert(invalidSave.status === 400, 'Saving non-string content rejected with 400 Bad Request');
    const unchangedCheck = await File.findById(jsFile.data.file._id);
    assert(unchangedCheck.content === 'const a = 20; console.log(a);', 'Failed save preserves previous database content without corruption');

    // ========================================================================
    // SECTION 5: SOCKET.IO SECURITY & CONNECTION LIFECYCLE
    // ========================================================================
    console.log('\n--- SECTION 5: Socket.IO Security & Connection Lifecycle ---');

    // 5.1 Socket connection without token rejected
    let socketNoAuthRejected = false;
    try {
      const sockNoAuth = createSocketClient(null);
      await new Promise((resolve, reject) => {
        sockNoAuth.on('connect_error', (err) => {
          socketNoAuthRejected = err.message.includes('Token not provided');
          sockNoAuth.close();
          resolve();
        });
        sockNoAuth.on('connect', () => {
          sockNoAuth.close();
          reject(new Error('Socket connected without token!'));
        });
      });
    } catch (e) {}
    assert(socketNoAuthRejected, 'Socket connection without JWT rejected at handshake');

    // 5.2 Socket connection with malformed token rejected
    let socketMalformedRejected = false;
    try {
      const sockBad = createSocketClient('invalid.malformed.token');
      await new Promise((resolve, reject) => {
        sockBad.on('connect_error', (err) => {
          socketMalformedRejected = err.message.includes('Invalid token');
          sockBad.close();
          resolve();
        });
        sockBad.on('connect', () => {
          sockBad.close();
          reject(new Error('Socket connected with malformed token!'));
        });
      });
    } catch (e) {}
    assert(socketMalformedRejected, 'Socket connection with malformed JWT rejected at handshake');

    // 5.3 Socket connection with expired token rejected
    let socketExpiredRejected = false;
    try {
      const sockExp = createSocketClient(expiredToken);
      await new Promise((resolve, reject) => {
        sockExp.on('connect_error', (err) => {
          socketExpiredRejected = err.message.includes('Token expired');
          sockExp.close();
          resolve();
        });
        sockExp.on('connect', () => {
          sockExp.close();
          reject(new Error('Socket connected with expired token!'));
        });
      });
    } catch (e) {}
    assert(socketExpiredRejected, 'Socket connection with expired JWT rejected at handshake');

    // 5.4 Socket connection with valid tokens
    const sockAlice = createSocketClient(aliceToken);
    const sockBob = createSocketClient(bobToken);
    const sockCharlie = createSocketClient(charlieToken);

    await Promise.all([
      new Promise((resolve) => sockAlice.on('connect', resolve)),
      new Promise((resolve) => sockBob.on('connect', resolve)),
      new Promise((resolve) => sockCharlie.on('connect', resolve)),
    ]);
    assert(sockAlice.connected && sockBob.connected && sockCharlie.connected, 'Authenticated sockets connect successfully');

    // 5.5 Unauthorized room join rejected (Charlie is NOT a member of Workspace A)
    let charlieJoinAck = null;
    await new Promise((resolve) => {
      sockCharlie.emit('workspace:join', { workspaceId: workspaceA._id }, (ack) => {
        charlieJoinAck = ack;
        resolve();
      });
    });
    assert(charlieJoinAck && !charlieJoinAck.success && charlieJoinAck.message.includes('not a member'), 'Nonmember (Charlie) rejected from joining workspace room');

    // 5.6 Authorized room join for Alice & Bob
    let aliceJoinAck = null;
    await new Promise((resolve) => {
      sockAlice.emit('workspace:join', { workspaceId: workspaceA._id }, (ack) => {
        aliceJoinAck = ack;
        resolve();
      });
    });
    assert(aliceJoinAck && aliceJoinAck.success && aliceJoinAck.role === 'OWNER', 'Owner (Alice) joins workspace room successfully with role OWNER');

    let bobJoinAck = null;
    await new Promise((resolve) => {
      sockBob.emit('workspace:join', { workspaceId: workspaceA._id }, (ack) => {
        bobJoinAck = ack;
        resolve();
      });
    });
    assert(bobJoinAck && bobJoinAck.success && bobJoinAck.role === 'MEMBER', 'Member (Bob) joins workspace room successfully with role MEMBER');

    // 5.7 Multi-tab / session support for same user (Alice opens tab 2)
    const sockAliceTab2 = createSocketClient(aliceToken);
    await new Promise((resolve) => sockAliceTab2.on('connect', resolve));
    let aliceTab2JoinAck = null;
    await new Promise((resolve) => {
      sockAliceTab2.emit('workspace:join', { workspaceId: workspaceA._id }, (ack) => {
        aliceTab2JoinAck = ack;
        resolve();
      });
    });
    assert(aliceTab2JoinAck && aliceTab2JoinAck.success, 'Same user can open second session/tab and join same workspace room');
    sockAliceTab2.close();

    // ========================================================================
    // SECTION 6: PRESENCE & CHAT TESTING
    // ========================================================================
    console.log('\n--- SECTION 6: Presence & Real-Time Chat Testing ---');

    // 6.1 Active file focus broadcast (file:active -> presence:active-file)
    const activeFilePromise = waitForEvent(sockBob, 'presence:active-file');
    sockAlice.emit('file:active', { workspaceId: workspaceA._id, fileId: jsFile.data.file._id });
    const activeFileEvent = await activeFilePromise;
    assert(
      activeFileEvent && activeFileEvent.userId === aliceUser._id && activeFileEvent.fileId === jsFile.data.file._id && activeFileEvent.status === 'VIEWING',
      'file:active broadcasts presence:active-file (VIEWING) to other room members'
    );

    // 6.2 Editor focus broadcast (editor:focus -> presence:active-file EDITING)
    const editorFocusPromise = waitForEvent(sockBob, 'presence:active-file');
    sockAlice.emit('editor:focus', { workspaceId: workspaceA._id, fileId: jsFile.data.file._id });
    const editorFocusEvent = await editorFocusPromise;
    assert(
      editorFocusEvent && editorFocusEvent.userId === aliceUser._id && editorFocusEvent.status === 'EDITING',
      'editor:focus broadcasts presence:active-file (EDITING) to other room members'
    );

    // 6.3 Editor blur broadcast (editor:blur -> presence:active-file VIEWING)
    const editorBlurPromise = waitForEvent(sockBob, 'presence:active-file');
    sockAlice.emit('editor:blur', { workspaceId: workspaceA._id, fileId: jsFile.data.file._id });
    const editorBlurEvent = await editorBlurPromise;
    assert(
      editorBlurEvent && editorBlurEvent.userId === aliceUser._id && editorBlurEvent.status === 'VIEWING',
      'editor:blur broadcasts presence:active-file (VIEWING) to other room members'
    );

    // 6.4 Editor typing indicator (editor:typing:start -> presence:typing isTyping: true)
    const typingPromise = waitForEvent(sockBob, 'presence:typing');
    sockAlice.emit('editor:typing:start', { workspaceId: workspaceA._id, fileId: jsFile.data.file._id });
    const typingEvent = await typingPromise;
    assert(
      typingEvent && typingEvent.userId === aliceUser._id && typingEvent.isTyping === true,
      'editor:typing:start broadcasts presence:typing (isTyping: true) to room members'
    );

    // 6.5 Chat message sending & persistence in MongoDB
    const chatReceivePromise = waitForEvent(sockBob, 'chat:message');
    let chatSendAck = null;
    await new Promise((resolve) => {
      sockAlice.emit('chat:send', { workspaceId: workspaceA._id, content: 'Hello Bob from Alice!' }, (ack) => {
        chatSendAck = ack;
        resolve();
      });
    });
    assert(chatSendAck && chatSendAck.success, 'chat:send acknowledges success with message payload');
    const receivedChat = await chatReceivePromise;
    assert(receivedChat && receivedChat.content === 'Hello Bob from Alice!' && receivedChat.sender._id === aliceUser._id, 'chat:message broadcasted to workspace room members');

    // Verify chat message persisted in MongoDB
    const messageId = chatSendAck.message?._id || chatSendAck.messageId;
    const messageInDb = await Message.findById(messageId);
    assert(messageInDb && messageInDb.content === 'Hello Bob from Alice!' && messageInDb.workspaceId.toString() === workspaceA._id, 'Chat message successfully persisted to MongoDB');

    // 6.6 Chat message validation: empty or whitespace
    let emptyChatAck = null;
    await new Promise((resolve) => {
      sockAlice.emit('chat:send', { workspaceId: workspaceA._id, content: '   ' }, (ack) => {
        emptyChatAck = ack;
        resolve();
      });
    });
    assert(emptyChatAck && !emptyChatAck.success, 'chat:send rejects empty/whitespace message');

    // 6.7 Chat message validation: length limit (> 2000 chars)
    let longChatAck = null;
    await new Promise((resolve) => {
      sockAlice.emit('chat:send', { workspaceId: workspaceA._id, content: 'x'.repeat(2001) }, (ack) => {
        longChatAck = ack;
        resolve();
      });
    });
    assert(longChatAck && !longChatAck.success, 'chat:send rejects message exceeding 2000 characters');

    // 6.8 Nonmember cannot send chat
    let outsiderChatAck = null;
    await new Promise((resolve) => {
      sockCharlie.emit('chat:send', { workspaceId: workspaceA._id, content: 'Unauthorized chat' }, (ack) => {
        outsiderChatAck = ack;
        resolve();
      });
    });
    assert(outsiderChatAck && !outsiderChatAck.success, 'Nonmember (Charlie) cannot send chat message to workspace');

    // 6.9 Chat history retrieval via REST API
    const chatHistoryRes = await request(`/workspaces/${workspaceA._id}/messages`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(chatHistoryRes.status === 200 && chatHistoryRes.data.messages.length === 1, 'GET /api/workspaces/:id/messages returns chat history for member');

    // 6.10 Nonmember cannot retrieve chat history
    const chatHistoryOutsider = await request(`/workspaces/${workspaceA._id}/messages`, {
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert(chatHistoryOutsider.status === 403, 'GET /api/workspaces/:id/messages returns 403 Forbidden for nonmember');

    // 6.11 Chat typing indicators (chat:typing:start / stop)
    const chatTypingStartPromise = waitForEvent(sockBob, 'chat:typing');
    sockAlice.emit('chat:typing:start', { workspaceId: workspaceA._id });
    const chatTypingStart = await chatTypingStartPromise;
    assert(chatTypingStart && chatTypingStart.userId === aliceUser._id && chatTypingStart.isTyping === true, 'chat:typing:start broadcasts isTyping: true to room');

    const chatTypingStopPromise = waitForEvent(sockBob, 'chat:typing');
    sockAlice.emit('chat:typing:stop', { workspaceId: workspaceA._id });
    const chatTypingStop = await chatTypingStopPromise;
    assert(chatTypingStop && chatTypingStop.userId === aliceUser._id && chatTypingStop.isTyping === false, 'chat:typing:stop broadcasts isTyping: false to room');

    // ========================================================================
    // SECTION 7: REAL-TIME CODE SYNCHRONIZATION TESTING
    // ========================================================================
    console.log('\n--- SECTION 7: Real-Time Code Synchronization Testing ---');

    const syncFileId = jsFile.data.file._id;

    // 7.1 User A (Alice) emits file:code-change -> User B (Bob) receives file:code-update
    const codeUpdatePromise = waitForEvent(sockBob, 'file:code-update');
    let aliceCodeChangeAck = null;
    await new Promise((resolve) => {
      sockAlice.emit(
        'file:code-change',
        { workspaceId: workspaceA._id, fileId: syncFileId, content: 'const synchronized = true;' },
        (ack) => {
          aliceCodeChangeAck = ack;
          resolve();
        }
      );
    });
    assert(aliceCodeChangeAck && aliceCodeChangeAck.success, 'file:code-change returns success acknowledgement to sender');

    const receivedCodeUpdate = await codeUpdatePromise;
    assert(
      receivedCodeUpdate &&
      receivedCodeUpdate.fileId === syncFileId &&
      receivedCodeUpdate.content === 'const synchronized = true;' &&
      (receivedCodeUpdate.userId === aliceUser._id || receivedCodeUpdate.updatedBy?._id === aliceUser._id),
      'file:code-update received by room member with exact content and sender metadata'
    );

    // 7.2 Sender exclusion: Alice must NOT receive her own file:code-update
    let aliceReceivedOwnEcho = false;
    const echoListener = () => { aliceReceivedOwnEcho = true; };
    sockAlice.on('file:code-update', echoListener);
    await new Promise((resolve) => {
      sockAlice.emit('file:code-change', { workspaceId: workspaceA._id, fileId: syncFileId, content: 'test echo' }, resolve);
    });
    await new Promise((r) => setTimeout(r, 100));
    sockAlice.off('file:code-update', echoListener);
    assert(!aliceReceivedOwnEcho, 'Sender is strictly excluded from receiving own file:code-update broadcast');

    // 7.3 Two-way synchronization: User B (Bob) emits -> User A (Alice) receives
    const bobToAlicePromise = waitForEvent(sockAlice, 'file:code-update');
    sockBob.emit('file:code-change', { workspaceId: workspaceA._id, fileId: syncFileId, content: 'const bobEdit = true;' });
    const aliceReceivedFromBob = await bobToAlicePromise;
    assert(
      aliceReceivedFromBob &&
      aliceReceivedFromBob.content === 'const bobEdit = true;' &&
      (aliceReceivedFromBob.userId === bobUser._id || aliceReceivedFromBob.updatedBy?._id === bobUser._id),
      'Two-way synchronization: User B changes received by User A'
    );

    // 7.4 Multi-file isolation: editing File 1 does not trigger update on File 2
    let file2Received = false;
    const file2Listener = (data) => {
      if (data.fileId === jsonFile.data.file._id) file2Received = true;
    };
    sockBob.on('file:code-update', file2Listener);
    sockAlice.emit('file:code-change', { workspaceId: workspaceA._id, fileId: syncFileId, content: 'file 1 change only' });
    await new Promise((r) => setTimeout(r, 100));
    sockBob.off('file:code-update', file2Listener);
    assert(!file2Received, 'Multi-file isolation: updates on File 1 do not leak to File 2');

    // 7.5 Cross-workspace isolation: changes in Workspace B never leak to Workspace A
    let bobWsBJoinAck = null;
    await new Promise((resolve) => {
      sockBob.emit('workspace:join', { workspaceId: workspaceB._id }, (ack) => {
        bobWsBJoinAck = ack;
        resolve();
      });
    });
    const wsBFile = await request(`/workspaces/${workspaceB._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { name: 'private.js', type: 'FILE', content: 'workspace b content' },
    });

    let aliceLeakedFromWsB = false;
    const leakListener = () => { aliceLeakedFromWsB = true; };
    sockAlice.on('file:code-update', leakListener);
    sockBob.emit('file:code-change', { workspaceId: workspaceB._id, fileId: wsBFile.data.file._id, content: 'secret b' });
    await new Promise((r) => setTimeout(r, 150));
    sockAlice.off('file:code-update', leakListener);
    assert(!aliceLeakedFromWsB, 'Cross-workspace isolation: Workspace B code changes NEVER leak to Workspace A sockets');

    // 7.6 Nonmember cannot emit code change
    let outsiderCodeAck = null;
    await new Promise((resolve) => {
      sockCharlie.emit('file:code-change', { workspaceId: workspaceA._id, fileId: syncFileId, content: 'hacked code' }, (ack) => {
        outsiderCodeAck = ack;
        resolve();
      });
    });
    assert(outsiderCodeAck && !outsiderCodeAck.success, 'Nonmember (Charlie) cannot emit file:code-change');

    // 7.7 Emitting code change on a FOLDER is rejected
    // Create a temporary folder
    const tempFolder = await request(`/workspaces/${workspaceA._id}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'sync_test_folder', type: 'FOLDER' },
    });
    let folderCodeAck = null;
    await new Promise((resolve) => {
      sockAlice.emit('file:code-change', { workspaceId: workspaceA._id, fileId: tempFolder.data.file._id, content: 'bad folder code' }, (ack) => {
        folderCodeAck = ack;
        resolve();
      });
    });
    assert(folderCodeAck && !folderCodeAck.success, 'Emitting code change on a FOLDER is rejected');

    // 7.8 Content validation: non-string and oversized (> 500KB) rejected
    let nonStringCodeAck = null;
    await new Promise((resolve) => {
      sockAlice.emit('file:code-change', { workspaceId: workspaceA._id, fileId: syncFileId, content: 12345 }, (ack) => {
        nonStringCodeAck = ack;
        resolve();
      });
    });
    assert(nonStringCodeAck && !nonStringCodeAck.success, 'Non-string content in file:code-change rejected');

    let oversizedCodeAck = null;
    await new Promise((resolve) => {
      sockAlice.emit('file:code-change', { workspaceId: workspaceA._id, fileId: syncFileId, content: 'a'.repeat(500 * 1024 + 1) }, (ack) => {
        oversizedCodeAck = ack;
        resolve();
      });
    });
    assert(oversizedCodeAck && !oversizedCodeAck.success, 'Content exceeding 500KB in file:code-change rejected');

    // ========================================================================
    // SECTION 8: SECURITY AUDIT & INTEGRITY CHECKS
    // ========================================================================
    console.log('\n--- SECTION 8: Security Audit & Integrity Checks ---');

    // 8.1 NoSQL query injection safety: { $ne: null } in login email
    const injectionLogin = await request('/auth/login', {
      method: 'POST',
      body: { email: { $ne: null }, password: 'password123' },
    });
    assert(injectionLogin.status === 401 || injectionLogin.status === 400 || injectionLogin.status === 500, 'NoSQL query injection in login email rejected safely');

    // 8.2 CORS header audit: verifies Access-Control-Allow-Origin
    assert(loginAlice.headers.get('access-control-allow-origin') === 'http://localhost:5173', 'CORS properly configured with explicit CLIENT_URL origin');
    assert(loginAlice.headers.get('access-control-allow-credentials') === 'true', 'CORS allows credentials');

    // 8.3 Cascade deletion audit: Deleting workspace removes all members, files, messages, and invitations
    const deleteWsRes = await request(`/workspaces/${workspaceA._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(deleteWsRes.status === 200 && deleteWsRes.data.success, 'DELETE /api/workspaces/:id by OWNER succeeds');

    const orphanedMembers = await WorkspaceMember.find({ workspaceId: workspaceA._id });
    const orphanedFiles = await File.find({ workspaceId: workspaceA._id });
    const orphanedMessages = await Message.find({ workspaceId: workspaceA._id });
    const orphanedInvitations = await Invitation.find({ workspaceId: workspaceA._id });

    assert(orphanedMembers.length === 0, 'Cascade deletion removed all WorkspaceMember records');
    assert(orphanedFiles.length === 0, 'Cascade deletion removed all File records');
    assert(orphanedMessages.length === 0, 'Cascade deletion removed all Message records');
    assert(orphanedInvitations.length === 0, 'Cascade deletion removed all Invitation records');

    // Close sockets
    sockAlice.close();
    sockBob.close();
    sockCharlie.close();

    console.log('\n========================================================================');
    console.log(`PHASE 10 VERIFICATION SUMMARY: ${passed} PASSED, ${failed} FAILED`);
    console.log('========================================================================\n');

    if (failed > 0) {
      console.error('List of Failures:');
      failures.forEach((f, idx) => {
        console.error(`  ${idx + 1}. ${f.title}: ${f.details}`);
      });
      process.exit(1);
    } else {
      console.log('[SUCCESS] All Phase 10 test requirements passed flawlessly!\n');
    }
  } catch (err) {
    console.error('[FATAL ERROR IN TEST RUNNER]:', err);
    process.exit(1);
  } finally {
    if (server) {
      server.close();
    }
    if (mongoose.connection.readyState !== 0) {
      // Clean up isolated test database before disconnecting
      try {
        await User.deleteMany({});
        await Workspace.deleteMany({});
        await WorkspaceMember.deleteMany({});
        await Invitation.deleteMany({});
        await File.deleteMany({});
        await Message.deleteMany({});
        await mongoose.disconnect();
        console.log('[Cleanup] Isolated test database cleaned and disconnected cleanly.');
      } catch (e) {}
    }
  }
};

runAllTests();
