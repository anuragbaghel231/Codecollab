/**
 * Phase 4 Verification Suite
 * Tests all File and Folder endpoints, hierarchy validation, recursive deletion, and authorization rules.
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
let charlieToken, charlieId;  // Non-member of Workspace A, Owner of Workspace B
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
  } catch (e) {
    // text
  }
  return { status: res.status, data };
};

const runAllTests = async () => {
  console.log('\n========================================');
  console.log('   STARTING PHASE 4 VERIFICATION SUITE   ');
  console.log('========================================\n');

  let passed = 0;
  let failed = 0;

  const assert = (condition, title, details = '') => {
    if (condition) {
      console.log(`  \x1b[32m[PASS]\x1b[0m ${title}`);
      passed++;
    } else {
      console.error(`  \x1b[31m[FAIL]\x1b[0m ${title}`);
      if (details) console.error(`         \x1b[33m${details}\x1b[0m`);
      failed++;
    }
  };

  try {
    // 0. Setup Test Users & Workspaces
    console.log('--- 0. Setup Test Users & Workspaces ---');
    const timestamp = Date.now();

    // Register & Login Alice
    const aliceEmail = `alice_p4_${timestamp}@test.com`;
    const regAlice = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Alice Owner', email: aliceEmail, password: 'password123' },
    });
    const logAlice = await request('/auth/login', {
      method: 'POST',
      body: { email: aliceEmail, password: 'password123' },
    });
    aliceToken = logAlice.data?.token;
    aliceId = logAlice.data?.user?._id;
    assert(regAlice.status === 201 && !!aliceToken, 'Registered and logged in Alice (Owner of Workspace A)');

    // Register & Login Bob
    const bobEmail = `bob_p4_${timestamp}@test.com`;
    const regBob = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Bob Member', email: bobEmail, password: 'password123' },
    });
    const logBob = await request('/auth/login', {
      method: 'POST',
      body: { email: bobEmail, password: 'password123' },
    });
    bobToken = logBob.data?.token;
    bobId = logBob.data?.user?._id;
    assert(regBob.status === 201 && !!bobToken, 'Registered and logged in Bob (Member of Workspace A)');

    // Register & Login Charlie
    const charlieEmail = `charlie_p4_${timestamp}@test.com`;
    const regCharlie = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Charlie Outsider', email: charlieEmail, password: 'password123' },
    });
    const logCharlie = await request('/auth/login', {
      method: 'POST',
      body: { email: charlieEmail, password: 'password123' },
    });
    charlieToken = logCharlie.data?.token;
    charlieId = logCharlie.data?.user?._id;
    assert(regCharlie.status === 201 && !!charlieToken, 'Registered and logged in Charlie (Outsider / Owner of Workspace B)');

    // Alice creates Workspace A
    const wsARes = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: `Alice Workspace ${timestamp}`, description: 'Workspace A for File Tests' },
    });
    workspaceAId = wsARes.data.workspace._id;
    assert(wsARes.status === 201 && workspaceAId, 'Alice created Workspace A');

    // Add Bob as Member of Workspace A
    const invRes = await request(`/workspaces/${workspaceAId}/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { email: bobEmail },
    });
    const invitationId = invRes.data?.invitation?._id;
    const acceptRes = await request(`/invitations/${invitationId}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(acceptRes.status === 200, 'Bob accepted invitation and joined Workspace A as MEMBER');

    // Charlie creates Workspace B
    const wsBRes = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { name: `Charlie Workspace ${timestamp}`, description: 'Workspace B' },
    });
    workspaceBId = wsBRes.data.workspace._id;
    assert(wsBRes.status === 201 && workspaceBId, 'Charlie created Workspace B');

    // --- 1. File & Folder Creation Tests ---
    console.log('\n--- 1. File and Folder Creation Tests ---');
    let srcFolderId, readmeFileId, componentsFolderId, navbarFileId;

    // 1. Create a root folder: src
    const srcRes = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'src', type: 'FOLDER', parentId: null },
    });
    srcFolderId = srcRes.data?.file?._id;
    assert(
      srcRes.status === 201 && srcRes.data.file.name === 'src' && srcRes.data.file.type === 'FOLDER' && srcRes.data.file.parentId === null,
      '1. Create a root folder (src)',
      JSON.stringify(srcRes.data)
    );

    // 2. Create a root file: README.md
    const readmeRes = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'README.md', type: 'FILE', parentId: null, content: '# My Project\nWelcome!' },
    });
    readmeFileId = readmeRes.data?.file?._id;
    assert(
      readmeRes.status === 201 && readmeRes.data.file.name === 'README.md' && readmeRes.data.file.type === 'FILE' && readmeRes.data.file.content === '# My Project\nWelcome!',
      '2. Create a root file (README.md)',
      JSON.stringify(readmeRes.data)
    );

    // 3. Create a nested folder: components inside src
    const componentsRes = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` }, // Bob is a MEMBER, can create
      body: { name: 'components', type: 'FOLDER', parentId: srcFolderId },
    });
    componentsFolderId = componentsRes.data?.file?._id;
    assert(
      componentsRes.status === 201 && componentsRes.data.file.name === 'components' && componentsRes.data.file.parentId === srcFolderId,
      '3. Member creates a nested folder (src/components)',
      JSON.stringify(componentsRes.data)
    );

    // 4. Create a file inside nested folder: Navbar.jsx
    const navbarRes = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { name: 'Navbar.jsx', type: 'FILE', parentId: componentsFolderId, content: 'export default function Navbar() {}' },
    });
    navbarFileId = navbarRes.data?.file?._id;
    assert(
      navbarRes.status === 201 && navbarRes.data.file.name === 'Navbar.jsx' && navbarRes.data.file.parentId === componentsFolderId,
      '4. Create a file inside nested folder (src/components/Navbar.jsx)',
      JSON.stringify(navbarRes.data)
    );

    // 5. List workspace files and folders
    const listRes = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const filesList = listRes.data?.files || [];
    const hasSrc = filesList.some(f => f._id === srcFolderId && f.name === 'src' && f.content === undefined);
    const hasReadme = filesList.some(f => f._id === readmeFileId && f.name === 'README.md');
    const hasComponents = filesList.some(f => f._id === componentsFolderId && f.name === 'components');
    const hasNavbar = filesList.some(f => f._id === navbarFileId && f.name === 'Navbar.jsx');
    assert(
      listRes.status === 200 && filesList.length === 4 && hasSrc && hasReadme && hasComponents && hasNavbar,
      '5. List workspace file tree (returns 4 items with correct parentIds, folders have no content)',
      JSON.stringify(filesList.map(f => ({ name: f.name, type: f.type, parentId: f.parentId })))
    );

    // 6. Retrieve an individual file
    const getNavbarRes = await request(`/files/${navbarFileId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(
      getNavbarRes.status === 200 && getNavbarRes.data.file.name === 'Navbar.jsx' && getNavbarRes.data.file.content === 'export default function Navbar() {}',
      '6a. Retrieve individual file returns file and content'
    );

    // 6b. Retrieve folder returns folder without content
    const getFolderRes = await request(`/files/${componentsFolderId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(
      getFolderRes.status === 200 && getFolderRes.data.file.name === 'components' && getFolderRes.data.file.content === undefined,
      '6b. Retrieve individual folder returns folder without content property'
    );

    // 7. Rename a file
    const renameFileRes = await request(`/files/${navbarFileId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { name: 'Header.jsx' },
    });
    assert(
      renameFileRes.status === 200 && renameFileRes.data.file.name === 'Header.jsx',
      '7. Rename a file (Navbar.jsx -> Header.jsx)',
      JSON.stringify(renameFileRes.data)
    );

    // 8. Rename a folder
    const renameFolderRes = await request(`/files/${componentsFolderId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'views' },
    });
    assert(
      renameFolderRes.status === 200 && renameFolderRes.data.file.name === 'views',
      '8. Rename a folder (components -> views)',
      JSON.stringify(renameFolderRes.data)
    );

    // 9. Update file content
    const updateContentRes = await request(`/files/${navbarFileId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { content: '// Updated Header Component\nexport const Header = () => <header />;' },
    });
    assert(
      updateContentRes.status === 200 && updateContentRes.data.file.content === '// Updated Header Component\nexport const Header = () => <header />;',
      '9. Update file content',
      JSON.stringify(updateContentRes.data)
    );

    // 10. Verify content persists after retrieving again
    const verifyGetRes = await request(`/files/${navbarFileId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(
      verifyGetRes.status === 200 && verifyGetRes.data.file.content === '// Updated Header Component\nexport const Header = () => <header />;',
      '10. Verify updated content persists on subsequent GET'
    );

    // Create another file inside 'views' so we test deleting a single file
    const extraFileRes = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { name: 'Footer.jsx', type: 'FILE', parentId: componentsFolderId, content: 'export const Footer = () => <footer />;' },
    });
    const extraFileId = extraFileRes.data.file._id;

    // 11. Delete a single file
    const deleteFileRes = await request(`/files/${extraFileId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(
      deleteFileRes.status === 200 && deleteFileRes.data.deletedCount === 1,
      '11. Delete a single file (Footer.jsx)',
      JSON.stringify(deleteFileRes.data)
    );

    // 12. Delete a folder containing descendants (views contains Header.jsx)
    const deleteFolderRes = await request(`/files/${componentsFolderId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(
      deleteFolderRes.status === 200 && deleteFolderRes.data.deletedCount === 2, // folder 'views' + file 'Header.jsx'
      '12. Delete folder containing descendants (views + Header.jsx) recursively deletes both',
      JSON.stringify(deleteFolderRes.data)
    );

    // 13. Verify folder deletion removes descendants completely from DB
    const checkHeader = await File.findById(navbarFileId);
    const checkViews = await File.findById(componentsFolderId);
    assert(
      checkHeader === null && checkViews === null,
      '13. Confirmed folder and all nested descendants no longer exist in MongoDB'
    );

    // --- 2. Validation Edge Cases ---
    console.log('\n--- 2. Validation Edge Cases ---');

    // 14. Empty name
    const emptyNameRes = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: '   ', type: 'FILE' },
    });
    assert(emptyNameRes.status === 400, '14. Reject empty or whitespace-only name (400)');

    // 15. Invalid type
    const invalidTypeRes = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'invalid.txt', type: 'IMAGE' },
    });
    assert(invalidTypeRes.status === 400, '15. Reject invalid type != FILE or FOLDER (400)');

    // 16. Duplicate sibling name under same parent
    const dupRes = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'README.md', type: 'FILE', parentId: null },
    });
    assert(dupRes.status === 409, '16. Reject duplicate sibling name under same parent (409 Conflict)');

    // 17. Nonexistent parent folder
    const fakeObjectId = new mongoose.Types.ObjectId().toString();
    const nonExistentParentRes = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'test.js', type: 'FILE', parentId: fakeObjectId },
    });
    assert(nonExistentParentRes.status === 404, '17. Reject nonexistent parent folder (404)');

    // 18. Parent points to a FILE rather than a FOLDER
    const parentIsFileRes = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'child.js', type: 'FILE', parentId: readmeFileId },
    });
    assert(parentIsFileRes.status === 400, '18. Reject when parentId points to a FILE instead of FOLDER (400)');

    // 19. Parent belongs to another workspace
    // Create folder in Workspace B
    const charlieFolderRes = await request(`/workspaces/${workspaceBId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { name: 'charlie-folder', type: 'FOLDER' },
    });
    const charlieFolderId = charlieFolderRes.data.file._id;

    // Alice tries to create file in Workspace A with parent from Workspace B
    const crossParentRes = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'sneaky.js', type: 'FILE', parentId: charlieFolderId },
    });
    assert(crossParentRes.status === 400, '19. Reject parent belonging to a different workspace (400)');

    // 20. Invalid ObjectId format
    const invalidIdRes = await request('/files/123-not-an-id', {
      method: 'GET',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(invalidIdRes.status === 400, '20. Reject invalid MongoDB ObjectId format (400)');

    // 21. Missing file (404)
    const missingFileRes = await request(`/files/${fakeObjectId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(missingFileRes.status === 404, '21. Nonexistent file returns 404');

    // 22. Attempt to save content to a folder
    const folderContentRes = await request(`/files/${srcFolderId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { content: 'this should fail' },
    });
    assert(folderContentRes.status === 400, '22. Reject attempt to save content to a folder (400)');

    // 23. Reject name with path separators
    const slashNameRes = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'nested/file.js', type: 'FILE' },
    });
    assert(slashNameRes.status === 400, '23. Reject name containing path separators / or \\ (400)');

    // --- 3. Authorization Tests ---
    console.log('\n--- 3. Authorization Tests ---');

    // 24. Owner accesses workspace files (Alice -> Workspace A)
    const ownerList = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(ownerList.status === 200, '24. Owner (Alice) can list files in Workspace A');

    // 25. Member accesses workspace files (Bob -> Workspace A)
    const memberList = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(memberList.status === 200, '25. Member (Bob) can list files in Workspace A');

    // 26. Non-member attempts to list files (Charlie -> Workspace A)
    const nonMemberList = await request(`/workspaces/${workspaceAId}/files`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert(nonMemberList.status === 403, '26. Non-member (Charlie) cannot list files in Workspace A (403)');

    // 27. Non-member attempts to get a file by ID (Charlie -> README.md in Workspace A)
    const nonMemberGet = await request(`/files/${readmeFileId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert(nonMemberGet.status === 403, '27. Non-member cannot get file by ID (403)');

    // 28. Non-member attempts to update file content (Charlie -> README.md)
    const nonMemberUpdate = await request(`/files/${readmeFileId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { content: 'hacked!' },
    });
    assert(nonMemberUpdate.status === 403, '28. Non-member cannot update file content (403)');

    // 29. Non-member attempts to rename a file (Charlie -> README.md)
    const nonMemberRename = await request(`/files/${readmeFileId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { name: 'Hacked.md' },
    });
    assert(nonMemberRename.status === 403, '29. Non-member cannot rename a file (403)');

    // 30. Non-member attempts to delete a folder (Charlie -> src folder)
    const nonMemberDelete = await request(`/files/${srcFolderId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert(nonMemberDelete.status === 403, '30. Non-member cannot delete a folder (403)');

    // 31. Cross-workspace access: Bob attempts to access Charlie's folder in Workspace B
    const crossAccess = await request(`/files/${charlieFolderId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(crossAccess.status === 403, '31. User from another workspace cannot access file ID (403)');

    // 32. Cascade delete on workspace: Deleting Workspace B removes its files
    await request(`/workspaces/${workspaceBId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    const checkCharlieFolder = await File.findById(charlieFolderId);
    assert(
      checkCharlieFolder === null,
      '32. Cascade delete: Deleting workspace removes all its associated files/folders'
    );

  } catch (error) {
    console.error('Fatal error during test execution:', error);
    failed++;
  } finally {
    console.log('\n========================================');
    console.log(`VERIFICATION SUMMARY: ${passed} PASSED, ${failed} FAILED`);
    console.log('========================================\n');

    if (server) {
      server.close();
    }
    await mongoose.connection.close();
    process.exit(failed > 0 ? 1 : 0);
  }
};

// Start test server on random open port and run
const start = async () => {
  await connectDB();
  server = http.createServer(app);
  server.listen(0, async () => {
    const port = server.address().port;
    baseUrl = `http://localhost:${port}/api`;
    console.log(`Test server running at ${baseUrl}`);
    await runAllTests();
  });
};

start();
