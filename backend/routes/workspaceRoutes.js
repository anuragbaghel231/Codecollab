const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const {
  validateObjectId,
  requireWorkspaceMember,
  requireWorkspaceOwner,
} = require('../middleware/workspaceAuth');
const {
  createWorkspace,
  getWorkspaces,
  getWorkspaceById,
  updateWorkspace,
  deleteWorkspace,
} = require('../controllers/workspaceController');
const {
  getWorkspaceMembers,
  removeWorkspaceMember,
} = require('../controllers/memberController');
const { createInvitation } = require('../controllers/invitationController');
const {
  getWorkspaceFiles,
  createFileOrFolder,
} = require('../controllers/fileController');
const { getWorkspaceMessages } = require('../controllers/messageController');

const router = express.Router();

// Workspace CRUD routes
router.post('/', requireAuth, createWorkspace);
router.get('/', requireAuth, getWorkspaces);
router.get(
  '/:id',
  requireAuth,
  validateObjectId('id'),
  requireWorkspaceMember,
  getWorkspaceById
);
router.put(
  '/:id',
  requireAuth,
  validateObjectId('id'),
  requireWorkspaceMember,
  requireWorkspaceOwner,
  updateWorkspace
);
router.delete(
  '/:id',
  requireAuth,
  validateObjectId('id'),
  requireWorkspaceMember,
  requireWorkspaceOwner,
  deleteWorkspace
);

// Membership routes
router.get(
  '/:id/members',
  requireAuth,
  validateObjectId('id'),
  requireWorkspaceMember,
  getWorkspaceMembers
);
router.delete(
  '/:id/members/:userId',
  requireAuth,
  validateObjectId('id'),
  requireWorkspaceMember,
  requireWorkspaceOwner,
  removeWorkspaceMember
);

// Invitation route under workspace
router.post(
  '/:id/invitations',
  requireAuth,
  validateObjectId('id'),
  requireWorkspaceMember,
  requireWorkspaceOwner,
  createInvitation
);

// File and folder routes under workspace
router.get(
  '/:id/files',
  requireAuth,
  validateObjectId('id'),
  requireWorkspaceMember,
  getWorkspaceFiles
);
router.post(
  '/:id/files',
  requireAuth,
  validateObjectId('id'),
  requireWorkspaceMember,
  createFileOrFolder
);

// Chat history route under workspace (Phase 8)
router.get(
  '/:id/messages',
  requireAuth,
  validateObjectId('id'),
  requireWorkspaceMember,
  getWorkspaceMessages
);

module.exports = router;
