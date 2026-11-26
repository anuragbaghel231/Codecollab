const mongoose = require('mongoose');
const WorkspaceMember = require('../models/WorkspaceMember');

/**
 * @desc    Get all members of a workspace
 * @route   GET /api/workspaces/:id/members
 * @access  Private (Workspace Member or Owner)
 */
const getWorkspaceMembers = async (req, res) => {
  try {
    const workspaceId = req.workspace._id;

    // Fetch members and populate user details safely (excluding passwordHash)
    const members = await WorkspaceMember.find({ workspaceId })
      .populate('userId', 'name email createdAt')
      .sort({ joinedAt: 1 });

    const safeMembers = members
      .filter((m) => m.userId != null)
      .map((m) => ({
        memberId: m._id,
        user: {
          _id: m.userId._id,
          name: m.userId.name,
          email: m.userId.email,
        },
        role: m.role,
        joinedAt: m.joinedAt,
      }));

    return res.json({
      success: true,
      members: safeMembers,
    });
  } catch (error) {
    console.error('Error fetching workspace members:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error fetching workspace members',
    });
  }
};

/**
 * @desc    Remove a member from a workspace
 * @route   DELETE /api/workspaces/:id/members/:userId
 * @access  Private (Workspace Owner only)
 */
const removeWorkspaceMember = async (req, res) => {
  try {
    const workspaceId = req.workspace._id;
    const { userId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid user ID format',
      });
    }

    // Rule: Owner cannot remove themselves through the member-removal endpoint.
    // Workspace must not be left without a valid owner (ownership transfer not implemented in Phase 3).
    if (req.user._id.toString() === userId.toString()) {
      return res.status(400).json({
        success: false,
        message: 'Workspace owner cannot be removed. To delete the workspace, use the delete workspace endpoint.',
      });
    }

    // Check if target user is actually a member of this workspace
    const targetMembership = await WorkspaceMember.findOne({
      workspaceId,
      userId,
    });

    if (!targetMembership) {
      return res.status(404).json({
        success: false,
        message: 'User is not a member of this workspace',
      });
    }

    // Ensure the target is not another owner
    if (targetMembership.role === 'OWNER') {
      return res.status(400).json({
        success: false,
        message: 'Cannot remove a workspace owner',
      });
    }

    await WorkspaceMember.findByIdAndDelete(targetMembership._id);

    return res.json({
      success: true,
      message: 'Member removed from workspace successfully',
    });
  } catch (error) {
    console.error('Error removing workspace member:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error removing workspace member',
    });
  }
};

module.exports = {
  getWorkspaceMembers,
  removeWorkspaceMember,
};
