const mongoose = require('mongoose');
const User = require('../models/User');
const Workspace = require('../models/Workspace');
const WorkspaceMember = require('../models/WorkspaceMember');
const Invitation = require('../models/Invitation');

/**
 * @desc    Create an invitation for an existing registered user
 * @route   POST /api/workspaces/:id/invitations
 * @access  Private (Workspace Owner only)
 */
const createInvitation = async (req, res) => {
  try {
    const workspaceId = req.workspace._id;
    const { email } = req.body;

    if (!email || typeof email !== 'string' || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Valid invitee email is required',
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    // The target user must be an existing registered user
    const targetUser = await User.findOne({ email: normalizedEmail });
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: `No user found with email "${normalizedEmail}"`,
      });
    }

    // Owner cannot invite themselves
    if (targetUser._id.equals(req.user._id)) {
      return res.status(400).json({
        success: false,
        message: 'You cannot invite yourself to your own workspace',
      });
    }

    // Target cannot already be a member
    const existingMember = await WorkspaceMember.findOne({
      workspaceId,
      userId: targetUser._id,
    });
    if (existingMember) {
      return res.status(409).json({
        success: false,
        message: 'This user is already a member of this workspace',
      });
    }

    // Check for an existing PENDING invitation
    const existingPending = await Invitation.findOne({
      workspaceId,
      inviteeId: targetUser._id,
      status: 'PENDING',
    });
    if (existingPending) {
      return res.status(409).json({
        success: false,
        message: 'A pending invitation already exists for this user',
      });
    }

    // If there was a previously REJECTED invitation, we update it to PENDING with fresh inviter,
    // or create a new one. Updating existing maintains clean history.
    let invitation = await Invitation.findOne({
      workspaceId,
      inviteeId: targetUser._id,
    });

    if (invitation) {
      invitation.status = 'PENDING';
      invitation.inviterId = req.user._id;
      await invitation.save();
    } else {
      invitation = await Invitation.create({
        workspaceId,
        inviterId: req.user._id,
        inviteeId: targetUser._id,
        status: 'PENDING',
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Invitation sent successfully',
      invitation: {
        _id: invitation._id,
        workspaceId: invitation.workspaceId,
        inviterId: invitation.inviterId,
        invitee: {
          _id: targetUser._id,
          name: targetUser.name,
          email: targetUser.email,
        },
        status: invitation.status,
        createdAt: invitation.createdAt,
      },
    });
  } catch (error) {
    console.error('Error creating invitation:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error creating invitation',
    });
  }
};

/**
 * @desc    Get pending invitations for the authenticated user
 * @route   GET /api/invitations
 * @access  Private
 */
const getMyInvitations = async (req, res) => {
  try {
    const invitations = await Invitation.find({
      inviteeId: req.user._id,
      status: 'PENDING',
    })
      .populate('workspaceId', 'name description')
      .populate('inviterId', 'name email')
      .sort({ createdAt: -1 });

    const safeInvitations = invitations
      .filter((inv) => inv.workspaceId != null) // Filter out invitations for deleted workspaces
      .map((inv) => ({
        _id: inv._id,
        workspace: {
          _id: inv.workspaceId._id,
          name: inv.workspaceId.name,
          description: inv.workspaceId.description,
        },
        inviter: {
          _id: inv.inviterId?._id,
          name: inv.inviterId?.name,
          email: inv.inviterId?.email,
        },
        status: inv.status,
        createdAt: inv.createdAt,
      }));

    return res.json({
      success: true,
      invitations: safeInvitations,
    });
  } catch (error) {
    console.error('Error fetching invitations:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error fetching invitations',
    });
  }
};

/**
 * @desc    Accept a pending invitation
 * @route   POST /api/invitations/:id/accept
 * @access  Private (Invitee only)
 */
const acceptInvitation = async (req, res) => {
  try {
    const invitationId = req.params.id;

    if (!mongoose.Types.ObjectId.isValid(invitationId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid invitation ID format',
      });
    }

    const invitation = await Invitation.findById(invitationId);
    if (!invitation) {
      return res.status(404).json({
        success: false,
        message: 'Invitation not found',
      });
    }

    // Only the authenticated invitee can accept
    if (!invitation.inviteeId.equals(req.user._id)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: You are not authorized to accept this invitation',
      });
    }

    if (invitation.status !== 'PENDING') {
      return res.status(400).json({
        success: false,
        message: `Invitation is no longer pending (current status: ${invitation.status})`,
      });
    }

    // Ensure the workspace still exists
    const workspace = await Workspace.findById(invitation.workspaceId);
    if (!workspace) {
      return res.status(404).json({
        success: false,
        message: 'Workspace no longer exists',
      });
    }

    // Check if membership already exists to prevent duplicates
    let member = await WorkspaceMember.findOne({
      workspaceId: invitation.workspaceId,
      userId: req.user._id,
    });

    if (!member) {
      member = await WorkspaceMember.create({
        workspaceId: invitation.workspaceId,
        userId: req.user._id,
        role: 'MEMBER',
        joinedAt: new Date(),
      });
    }

    // Update invitation status
    invitation.status = 'ACCEPTED';
    await invitation.save();

    return res.json({
      success: true,
      message: 'Invitation accepted successfully',
      workspace: {
        _id: workspace._id,
        name: workspace.name,
        description: workspace.description,
        role: member.role,
      },
    });
  } catch (error) {
    console.error('Error accepting invitation:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error accepting invitation',
    });
  }
};

/**
 * @desc    Reject a pending invitation
 * @route   POST /api/invitations/:id/reject
 * @access  Private (Invitee only)
 */
const rejectInvitation = async (req, res) => {
  try {
    const invitationId = req.params.id;

    if (!mongoose.Types.ObjectId.isValid(invitationId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid invitation ID format',
      });
    }

    const invitation = await Invitation.findById(invitationId);
    if (!invitation) {
      return res.status(404).json({
        success: false,
        message: 'Invitation not found',
      });
    }

    // Only the authenticated invitee can reject
    if (!invitation.inviteeId.equals(req.user._id)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: You are not authorized to reject this invitation',
      });
    }

    if (invitation.status !== 'PENDING') {
      return res.status(400).json({
        success: false,
        message: `Invitation is no longer pending (current status: ${invitation.status})`,
      });
    }

    // Update status to REJECTED without creating any membership
    invitation.status = 'REJECTED';
    await invitation.save();

    return res.json({
      success: true,
      message: 'Invitation rejected successfully',
    });
  } catch (error) {
    console.error('Error rejecting invitation:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error rejecting invitation',
    });
  }
};

module.exports = {
  createInvitation,
  getMyInvitations,
  acceptInvitation,
  rejectInvitation,
};
