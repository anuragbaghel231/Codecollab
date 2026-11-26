/**
 * Phase 5 Verification Suite
 * Tests file content retrieval, file saving, MongoDB persistence,
 * folder protection, and authorization/security barriers for Monaco Editor integration.
 */
const dns = require('node:dns');
dns.setServers(['8.8.8.8']);
require('dotenv').config();
const http = require('http');
const mongoose = require('mongoose');
const app = require('./app');
const connectDB = require('./config/db');

const User = require('./models/User');
const Workspace = require('./models/Workspace');
const WorkspaceMember = require('./models/WorkspaceMember');
const Invitation = require('./models/Invitation');
const File = require('./models/File');

let server;
let baseUrl;

// Test state
let aliceToken, aliceId;      // Owner of Workspace A
let bobToken, bobId;          // Member of Workspace A
let charlieToken, charlieId;  // Non-member of Workspace A
let workspaceAId;
let jsFileId;
let jsonFileId;
let htmlFileId;
let unknownFileId;
let folderId;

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
  } catch (e) {
    // text response
  }
  return { status: res.status, data };
};

const runAllTests = async () => {
  console.log('\n========================================');
  console.log('   STARTING PHASE 5 VERIFICATION SUITE   ');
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
      const testWorkspaces = await Workspace.find({ name: { $regex: /Phase5/ } });
      const testWsIds = testWorkspaces.map((w) => w._id);
      await User.deleteMany({ email: { $regex: /@phase5test\.com$/ } });
      await WorkspaceMember.deleteMany({ workspaceId: { $in: testWsIds } });
      await Invitation.deleteMany({ workspaceId: { $in: testWsIds } });
      await File.deleteMany({ workspaceId: { $in: testWsIds } });
      await Workspace.deleteMany({ _id: { $in: testWsIds } });
    };

    await cleanDb();

    // 0. Setup Users & Workspace
    console.log('--- 0. Setup Test Users & Workspace ---');

    // Register & Login Alice
    const aliceEmail = `alice_${timestamp}@phase5test.com`;
    const regAlice = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Alice Owner', email: aliceEmail, password: 'Password123!' },
    });
    const logAlice = await request('/auth/login', {
      method: 'POST',
      body: { email: aliceEmail, password: 'Password123!' },
    });
    aliceToken = logAlice.data?.token;
    aliceId = logAlice.data?.user?._id;
    assert(regAlice.status === 201 && !!aliceToken, 'Registered and logged in Alice (Owner)');

    // Register & Login Bob
    const bobEmail = `bob_${timestamp}@phase5test.com`;
    const regBob = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Bob Member', email: bobEmail, password: 'Password123!' },
    });
    const logBob = await request('/auth/login', {
      method: 'POST',
      body: { email: bobEmail, password: 'Password123!' },
    });
    bobToken = logBob.data?.token;
    bobId = logBob.data?.user?._id;
    assert(regBob.status === 201 && !!bobToken, 'Registered and logged in Bob (Collaborator)');

    // Register & Login Charlie
    const charlieEmail = `charlie_${timestamp}@phase5test.com`;
    const regCharlie = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Charlie Outsider', email: charlieEmail, password: 'Password123!' },
    });
    const logCharlie = await request('/auth/login', {
      method: 'POST',
      body: { email: charlieEmail, password: 'Password123!' },
    });
    charlieToken = logCharlie.data?.token;
    charlieId = logCharlie.data?.user?._id;
    assert(regCharlie.status === 201 && !!charlieToken, 'Registered and logged in Charlie (Outsider)');

    // Alice creates Workspace A
    const wsRes = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: `Phase5 Workspace A ${timestamp}`, description: 'Monaco Editor Workspace' },
    });
    workspaceAId = wsRes.data.workspace._id;
    assert(wsRes.status === 201, 'Alice created Workspace A');

    // Invite Bob to Workspace A
    const inviteRes = await request(`/workspaces/${workspaceAId}/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { email: bobEmail },
    });
    const invitationId = inviteRes.data?.invitation?._id;

    // Bob accepts invitation
    const acceptRes = await request(`/invitations/${invitationId}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(acceptRes.status === 200, 'Bob accepted invitation and joined as MEMBER');

    // Create files for Monaco Editor testing
    console.log('\n--- 1. Seed Files for Monaco Editor ---');
    const jsCreate = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'index.js', type: 'FILE', content: 'console.log("Hello CodeCollab");' },
    });
    jsFileId = jsCreate.data.file._id;
    assert(jsCreate.status === 201, 'Created index.js with initial JavaScript content');

    const jsonCreate = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'config.json', type: 'FILE', content: '{\n  "version": "1.0.0"\n}' },
    });
    jsonFileId = jsonCreate.data.file._id;
    assert(jsonCreate.status === 201, 'Created config.json with JSON content');

    const htmlCreate = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'index.html', type: 'FILE', content: '<!DOCTYPE html>\n<html><body>Hi</body></html>' },
    });
    htmlFileId = htmlCreate.data.file._id;
    assert(htmlCreate.status === 201, 'Created index.html with HTML content');

    const unknownCreate = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'notes.xyzcustom', type: 'FILE', content: 'Arbitrary notes format' },
    });
    unknownFileId = unknownCreate.data.file._id;
    assert(unknownCreate.status === 201, 'Created notes.xyzcustom with unknown extension');

    const folderCreate = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'components', type: 'FOLDER' },
    });
    folderId = folderCreate.data.file._id;
    assert(folderCreate.status === 201, 'Created folder components');

    // 2. Content Loading Tests (GET /api/files/:fileId)
    console.log('\n--- 2. File Content Loading Tests (GET /api/files/:fileId) ---');
    const getJsAlice = await request(`/files/${jsFileId}`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(
      getJsAlice.status === 200 &&
      getJsAlice.data.file.content === 'console.log("Hello CodeCollab");' &&
      getJsAlice.data.file.name === 'index.js',
      'Owner (Alice) retrieves index.js content successfully'
    );

    const getJsBob = await request(`/files/${jsFileId}`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(
      getJsBob.status === 200 &&
      getJsBob.data.file.content === 'console.log("Hello CodeCollab");',
      'Member (Bob) retrieves index.js content successfully'
    );

    const getFolderAlice = await request(`/files/${folderId}`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(
      getFolderAlice.status === 200 &&
      getFolderAlice.data.file.type === 'FOLDER' &&
      getFolderAlice.data.file.content === undefined,
      'Retrieving folder returns FOLDER document without content property'
    );

    // 3. Saving File Content (PUT /api/files/:fileId)
    console.log('\n--- 3. File Content Saving Tests (PUT /api/files/:fileId) ---');
    const newJsCode = 'function greet(name) {\n  return `Hello, ${name}!`;\n}\nconsole.log(greet("Alice"));';
    const saveResAlice = await request(`/files/${jsFileId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { content: newJsCode },
    });
    assert(
      saveResAlice.status === 200 &&
      saveResAlice.data.file.content === newJsCode &&
      saveResAlice.data.file.updatedBy.toString() === aliceId.toString(),
      'Alice saves updated JavaScript content; updatedBy set to Alice'
    );

    // Verify persistence in MongoDB on separate GET
    const verifyGet = await request(`/files/${jsFileId}`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(
      verifyGet.status === 200 && verifyGet.data.file.content === newJsCode,
      'Subsequent GET confirms saved code persisted in MongoDB'
    );

    // Bob (Member) updates the same file
    const bobUpdatedCode = 'export const add = (a, b) => a + b;';
    const saveResBob = await request(`/files/${jsFileId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { content: bobUpdatedCode },
    });
    assert(
      saveResBob.status === 200 &&
      saveResBob.data.file.content === bobUpdatedCode &&
      saveResBob.data.file.updatedBy.toString() === bobId.toString(),
      'Bob saves updated code; updatedBy updated to Bob'
    );

    // Save empty file content
    const emptySave = await request(`/files/${jsFileId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { content: '' },
    });
    assert(
      emptySave.status === 200 && emptySave.data.file.content === '',
      'Saving empty string content persists correctly'
    );

    // 4. Folder Content Protection
    console.log('\n--- 4. Folder Content Protection Tests ---');
    const saveToFolder = await request(`/files/${folderId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { content: 'This should be rejected' },
    });
    assert(
      saveToFolder.status === 400 &&
      saveToFolder.data.message === 'Cannot save content to a folder document',
      'Saving content to a FOLDER document is rejected with 400 Bad Request'
    );

    // 5. Authorization & Security Checks
    console.log('\n--- 5. Security and Access Control Tests ---');
    // Charlie (outsider) cannot GET file
    const charlieGet = await request(`/files/${jsFileId}`, {
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert(charlieGet.status === 403, 'Non-member (Charlie) cannot read file in Workspace A (403 Forbidden)');

    // Charlie cannot PUT file content
    const charlieSave = await request(`/files/${jsFileId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { content: 'Malicious overwrite' },
    });
    assert(charlieSave.status === 403, 'Non-member (Charlie) cannot save file in Workspace A (403 Forbidden)');

    // Missing token
    const missingTokenGet = await request(`/files/${jsFileId}`);
    assert(missingTokenGet.status === 401, 'Request without JWT token is rejected (401 Unauthorized)');

    const missingTokenPut = await request(`/files/${jsFileId}`, {
      method: 'PUT',
      body: { content: 'Unauthenticated write' },
    });
    assert(missingTokenPut.status === 401, 'Save without JWT token is rejected (401 Unauthorized)');

    // Invalid / forged token
    const invalidTokenPut = await request(`/files/${jsFileId}`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer forged.fake.jwt.token' },
      body: { content: 'Forged write' },
    });
    assert(invalidTokenPut.status === 401, 'Save with forged JWT token is rejected (401 Unauthorized)');

    // Nonexistent file ID
    const fakeId = new mongoose.Types.ObjectId();
    const notFoundGet = await request(`/files/${fakeId}`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(notFoundGet.status === 404, 'Nonexistent fileId returns 404 Not Found');

    const notFoundPut = await request(`/files/${fakeId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { content: 'Lost update' },
    });
    assert(notFoundPut.status === 404, 'Saving to nonexistent fileId returns 404 Not Found');

    // Invalid ObjectId format
    const invalidIdGet = await request(`/files/not-a-valid-id`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(invalidIdGet.status === 400, 'Invalid ObjectId format returns 400 Bad Request');

    // Verify DB integrity: Charlie was unable to modify index.js
    const finalVerify = await request(`/files/${jsFileId}`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(
      finalVerify.data.file.content === '',
      'Database verified: malicious/unauthorized updates did not alter file content'
    );

    console.log('\n========================================');
    console.log(`VERIFICATION SUMMARY: ${passed} PASSED, ${failed} FAILED`);
    console.log('========================================\n');

    await cleanDb();
    await mongoose.connection.close();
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
server.listen(0, () => {
  const port = server.address().port;
  baseUrl = `http://localhost:${port}/api`;
  console.log(`Test server running at ${baseUrl}`);
  runAllTests();
});
