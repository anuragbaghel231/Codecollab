/**
 * Phase 3 Verification Suite
 * Tests all Workspace, Membership, and Invitation endpoints and authorization rules.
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

let server;
let baseUrl;

// Test state
let aliceToken, aliceId;
let bobToken, bobId;
let charlieToken, charlieId;
let testWorkspaceId;
let testInvitationId;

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
  console.log('   STARTING PHASE 3 VERIFICATION SUITE   ');
  console.log('========================================\n');

  let passed = 0;
  let failed = 0;

  const assert = (condition, title, details = '') => {
    if (condition) {
      console.log(`  [PASS] ${title}`);
      passed++;
    } else {
      console.error(`  [FAIL] ${title} - ${details}`);
      failed++;
    }
  };

  try {
    // Connect to DB
    await connectDB();

    // Start ephemeral server
    server = http.createServer(app);
    await new Promise((resolve) => {
      server.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://localhost:${port}/api`;
        console.log(`Test server running at ${baseUrl}\n`);
        resolve();
      });
    });

    // Clean up test data
    const testEmails = ['alice_p3@test.com', 'bob_p3@test.com', 'charlie_p3@test.com'];
    await User.deleteMany({ email: { $in: testEmails } });
    await Workspace.deleteMany({ name: { $regex: /Phase3/ } });

    // 0. Register Test Users
    console.log('--- 0. Setup Test Users ---');
    const regAlice = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Alice Owner', email: 'alice_p3@test.com', password: 'password123' },
    });
    const logAlice = await request('/auth/login', {
      method: 'POST',
      body: { email: 'alice_p3@test.com', password: 'password123' },
    });
    aliceToken = logAlice.data.token;
    aliceId = logAlice.data.user._id;
    assert(regAlice.status === 201 && !!aliceToken, 'Registered and logged in Alice (Owner)');

    const regBob = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Bob Member', email: 'bob_p3@test.com', password: 'password123' },
    });
    const logBob = await request('/auth/login', {
      method: 'POST',
      body: { email: 'bob_p3@test.com', password: 'password123' },
    });
    bobToken = logBob.data.token;
    bobId = logBob.data.user._id;
    assert(regBob.status === 201 && !!bobToken, 'Registered and logged in Bob (Member/Invitee)');

    const regCharlie = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Charlie Outsider', email: 'charlie_p3@test.com', password: 'password123' },
    });
    const logCharlie = await request('/auth/login', {
      method: 'POST',
      body: { email: 'charlie_p3@test.com', password: 'password123' },
    });
    charlieToken = logCharlie.data.token;
    charlieId = logCharlie.data.user._id;
    assert(regCharlie.status === 201 && !!charlieToken, 'Registered and logged in Charlie (Non-member)');

    // ============================================
    // 1. Workspace Tests
    // ============================================
    console.log('\n--- 1. Workspace Tests ---');

    // Test 1.1: Create workspace as authenticated user
    const createRes = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'Phase3 Team Space', description: 'Testing workspace management' },
    });
    testWorkspaceId = createRes.data.workspace?._id;
    assert(createRes.status === 201 && !!testWorkspaceId, '1. Create workspace as authenticated user');

    // Test 1.2: Confirm creator has OWNER membership
    const ownerMember = await WorkspaceMember.findOne({
      workspaceId: testWorkspaceId,
      userId: aliceId,
    });
    assert(
      ownerMember && ownerMember.role === 'OWNER',
      '2. Creator has OWNER membership record in WorkspaceMember'
    );

    // Test 1.3: List owner's workspaces
    const listRes = await request('/workspaces', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const foundAliceWs = listRes.data.workspaces?.some((ws) => ws._id === testWorkspaceId && ws.role === 'OWNER');
    assert(listRes.status === 200 && foundAliceWs, "3. List the owner's workspaces");

    // Test 1.4: Get workspace details
    const getWsRes = await request(`/workspaces/${testWorkspaceId}`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(
      getWsRes.status === 200 && getWsRes.data.workspace?.name === 'Phase3 Team Space',
      '4. Get workspace details as member/owner'
    );

    // Test 1.5: Update workspace as owner
    const updateRes = await request(`/workspaces/${testWorkspaceId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'Phase3 Updated Space', description: 'Updated description' },
    });
    assert(
      updateRes.status === 200 && updateRes.data.workspace?.name === 'Phase3 Updated Space',
      '5. Update workspace details as the owner'
    );

    // Test 1.7: Attempt to view as non-member
    const viewNonMember = await request(`/workspaces/${testWorkspaceId}`, {
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert(viewNonMember.status === 403, '7. Non-member cannot view workspace details (403)');

    // ============================================
    // 2. Invitation Tests
    // ============================================
    console.log('\n--- 2. Invitation Tests ---');

    // Test 2.1: Invite an existing user
    const inviteBob = await request(`/workspaces/${testWorkspaceId}/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { email: 'bob_p3@test.com' },
    });
    testInvitationId = inviteBob.data.invitation?._id;
    assert(
      inviteBob.status === 201 && !!testInvitationId && inviteBob.data.invitation?.status === 'PENDING',
      '1. Invite an existing registered user'
    );

    // Test 2.2: Try inviting a nonexistent user
    const inviteFake = await request(`/workspaces/${testWorkspaceId}/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { email: 'nonexistent_user_xyz@test.com' },
    });
    assert(inviteFake.status === 404, '2. Try inviting a nonexistent user (404)');

    // Test 2.3: Try inviting the owner
    const inviteSelf = await request(`/workspaces/${testWorkspaceId}/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { email: 'alice_p3@test.com' },
    });
    assert(inviteSelf.status === 400, '3. Try inviting the owner themselves (400)');

    // Test 2.4: Try creating a duplicate pending invitation
    const inviteDup = await request(`/workspaces/${testWorkspaceId}/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { email: 'bob_p3@test.com' },
    });
    assert(inviteDup.status === 409, '4. Try creating duplicate pending invitation (409 Conflict)');

    // Test 2.5: List invitations as the intended invitee
    const listBobInv = await request('/invitations', {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    const bobHasInvite = listBobInv.data.invitations?.some((i) => i._id === testInvitationId);
    assert(listBobInv.status === 200 && bobHasInvite, '5. List invitations as intended invitee (Bob)');

    // Test 2.6: Ensure another user cannot read or accept that invitation
    const charlieListInv = await request('/invitations', {
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    const charlieHasBobsInvite = charlieListInv.data.invitations?.some((i) => i._id === testInvitationId);
    assert(!charlieHasBobsInvite, "6a. Another user (Charlie) cannot see Bob's invitation");

    const charlieAccept = await request(`/invitations/${testInvitationId}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert(charlieAccept.status === 403, "6b. Another user cannot accept Bob's invitation (403)");

    // Test 2.7: Accept a pending invitation
    const bobAccept = await request(`/invitations/${testInvitationId}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(bobAccept.status === 200, '7. Accept pending invitation as invitee');

    // Test 2.8: Verify member record created with role MEMBER
    const bobMember = await WorkspaceMember.findOne({
      workspaceId: testWorkspaceId,
      userId: bobId,
    });
    assert(bobMember && bobMember.role === 'MEMBER', '8. Member record created with role MEMBER');

    // Test 2.9: Verify invitation status changed to ACCEPTED
    const updatedInv = await Invitation.findById(testInvitationId);
    assert(updatedInv && updatedInv.status === 'ACCEPTED', '9. Invitation status updated to ACCEPTED');

    // Test 2.11: Attempt to accept an already processed invitation
    const reAccept = await request(`/invitations/${testInvitationId}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(reAccept.status === 400, '11. Attempt to accept an already processed invitation fails (400)');

    // Test 2.12: Try to join by changing a client-supplied user ID
    // Note: The acceptance endpoint derives user identity solely from req.user
    const fakeIdAttempt = await request(`/invitations/${testInvitationId}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { userId: bobId }, // Charlie pretends to be Bob in body
    });
    assert(fakeIdAttempt.status === 403, '12. Server uses authenticated req.user and rejects client-supplied user ID');

    // Test 2.10: Reject a pending invitation
    // Let's invite Charlie, then have Charlie reject it
    const inviteCharlie = await request(`/workspaces/${testWorkspaceId}/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { email: 'charlie_p3@test.com' },
    });
    const charlieInvId = inviteCharlie.data.invitation?._id;
    const rejectCharlie = await request(`/invitations/${charlieInvId}/reject`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    const rejectedInv = await Invitation.findById(charlieInvId);
    const charlieMemberCheck = await WorkspaceMember.findOne({
      workspaceId: testWorkspaceId,
      userId: charlieId,
    });
    assert(
      rejectCharlie.status === 200 && rejectedInv.status === 'REJECTED' && !charlieMemberCheck,
      '10. Reject pending invitation sets status REJECTED and creates no membership'
    );

    // ============================================
    // 3. Membership Tests
    // ============================================
    console.log('\n--- 3. Membership Tests ---');

    // Test 3.1: Owner can list members
    const ownerListMembers = await request(`/workspaces/${testWorkspaceId}/members`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(
      ownerListMembers.status === 200 && ownerListMembers.data.members?.length === 2,
      '1. Owner can list members (includes Alice and Bob)'
    );

    // Test 3.2: Member can list members
    const memberListMembers = await request(`/workspaces/${testWorkspaceId}/members`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(memberListMembers.status === 200, '2. Member can list members');

    // Test 3.3: Non-member cannot list members
    const nonMemberList = await request(`/workspaces/${testWorkspaceId}/members`, {
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert(nonMemberList.status === 403, '3. Non-member cannot list members (403)');

    // Test 1.6: Attempt to update workspace as a member
    const memberUpdate = await request(`/workspaces/${testWorkspaceId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { name: 'Hacked by Bob' },
    });
    assert(memberUpdate.status === 403, '1.6. Attempt to update workspace as regular member fails (403)');

    // Test 3.5: Regular member cannot remove another member
    const memberRemove = await request(`/workspaces/${testWorkspaceId}/members/${aliceId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(memberRemove.status === 403, '5. Regular member cannot remove another member (403)');

    // Test 3.6: Owner cannot be removed through the member-removal endpoint
    const removeOwnerAttempt = await request(`/workspaces/${testWorkspaceId}/members/${aliceId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(removeOwnerAttempt.status === 400, '6. Owner cannot be removed through member-removal endpoint (400)');

    // Test 3.7: Duplicate membership is prevented
    let dupMemberError = false;
    try {
      await WorkspaceMember.create({
        workspaceId: testWorkspaceId,
        userId: bobId,
        role: 'MEMBER',
      });
    } catch (e) {
      dupMemberError = e.code === 11000;
    }
    assert(dupMemberError, '7. Duplicate membership is strictly prevented by unique compound index');

    // Test 3.4: Owner can remove a member
    const removeBob = await request(`/workspaces/${testWorkspaceId}/members/${bobId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const bobStillMember = await WorkspaceMember.findOne({
      workspaceId: testWorkspaceId,
      userId: bobId,
    });
    assert(removeBob.status === 200 && !bobStillMember, '4. Owner can remove a member');

    // Test 1.9: Attempt to delete workspace as a member (Bob re-invited and re-joined or Charlie)
    // Create separate temporary workspace to test member deletion attempt vs owner deletion
    const tempWs = await request('/workspaces', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'Temporary Delete Space' },
    });
    const tempWsId = tempWs.data.workspace?._id;
    // Add Bob as MEMBER
    await WorkspaceMember.create({
      workspaceId: tempWsId,
      userId: bobId,
      role: 'MEMBER',
    });

    const bobDeleteAttempt = await request(`/workspaces/${tempWsId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(bobDeleteAttempt.status === 403, '1.9. Attempt to delete workspace as a member fails (403)');

    // Test 1.8: Delete as the owner (with cascade verification)
    const aliceDelete = await request(`/workspaces/${tempWsId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const cascadedMembers = await WorkspaceMember.find({ workspaceId: tempWsId });
    const cascadedInvs = await Invitation.find({ workspaceId: tempWsId });
    assert(
      aliceDelete.status === 200 && cascadedMembers.length === 0 && cascadedInvs.length === 0,
      '1.8. Delete workspace as owner cascades and removes all members & invitations'
    );

    // Clean up test workspace
    await request(`/workspaces/${testWorkspaceId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });

    console.log('\n========================================');
    console.log(`VERIFICATION SUMMARY: ${passed} PASSED, ${failed} FAILED`);
    console.log('========================================\n');
  } catch (err) {
    console.error('Fatal test error:', err);
    failed++;
  } finally {
    if (server) {
      server.close();
    }
    await mongoose.disconnect();
    process.exit(failed > 0 ? 1 : 0);
  }
};

runAllTests();
