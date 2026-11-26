const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const { validateObjectId } = require('../middleware/workspaceAuth');
const {
  getMyInvitations,
  acceptInvitation,
  rejectInvitation,
} = require('../controllers/invitationController');

const router = express.Router();

// List pending invitations for authenticated user
router.get('/', requireAuth, getMyInvitations);

// Accept pending invitation
router.post('/:id/accept', requireAuth, validateObjectId('id'), acceptInvitation);

// Reject pending invitation
router.post('/:id/reject', requireAuth, validateObjectId('id'), rejectInvitation);

module.exports = router;
