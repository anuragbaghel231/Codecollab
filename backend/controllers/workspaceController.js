const mongoose = require('mongoose');
const Workspace = require('../models/Workspace');
const WorkspaceMember = require('../models/WorkspaceMember');
const Invitation = require('../models/Invitation');
const File = require('../models/File');
const Message = require('../models/Message');

/**
 * @desc    Create a new workspace
 * @route   POST /api/workspaces
 * @access  Private
 */
const createWorkspace = async (req, res) => {
  let createdWorkspace = null;
  try {
    const { name, description } = req.body;

    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Workspace name is required',
      });
    }

    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 50) {
      return res.status(400).json({
        success: false,
        message: 'Workspace name must be between 2 and 50 characters',
      });
    }

    const trimmedDescription = typeof description === 'string' ? description.trim() : '';
    if (trimmedDescription.length > 500) {
      return res.status(400).json({
        success: false,
        message: 'Description cannot exceed 500 characters',
      });
    }

    // 1. Validate and cast authenticated user ID to ObjectId
    if (!req.user || !req.user._id || !mongoose.Types.ObjectId.isValid(req.user._id)) {
      console.error('[Workspace] Unauthorized creation attempt: invalid or missing user in req.user');
      return res.status(401).json({
        success: false,
        message: 'Unauthorized: Valid user authentication required',
      });
    }
    const ownerId = new mongoose.Types.ObjectId(req.user._id);

    // 2. Create and save the Workspace document
    createdWorkspace = await Workspace.create({
      name: trimmedName,
      description: trimmedDescription,
      ownerId,
    });

    console.log(`[Workspace] Created workspace "${createdWorkspace.name}" (ID: ${createdWorkspace._id}) by owner ${ownerId}`);

    // 3. Create WorkspaceMember document for the OWNER with correct ObjectId types
    const workspaceId = new mongoose.Types.ObjectId(createdWorkspace._id);

    try {
      // Idempotent upsert avoiding duplicate membership records
      await WorkspaceMember.findOneAndUpdate(
        {
          workspaceId,
          userId: ownerId,
        },
        {
          $setOnInsert: {
            workspaceId,
            userId: ownerId,
            role: 'OWNER',
            joinedAt: new Date(),
          },
        },
        {
          upsert: true,
          returnDocument: 'after',
          setDefaultsOnInsert: true,
        }
      );

      console.log(`[Workspace] Successfully created OWNER membership in WorkspaceMember for user ${ownerId} in workspace ${workspaceId}`);
    } catch (memberError) {
      console.error(`[Workspace] Failed to establish OWNER membership for workspace ${createdWorkspace._id}:`, memberError);
      // Clean up orphaned workspace if membership creation fails
      await Workspace.findByIdAndDelete(createdWorkspace._id);
      throw memberError;
    }

    return res.status(201).json({
      success: true,
      message: 'Workspace created successfully',
      workspace: {
        _id: createdWorkspace._id,
        name: createdWorkspace.name,
        description: createdWorkspace.description,
        ownerId: createdWorkspace.ownerId,
        role: 'OWNER',
        createdAt: createdWorkspace.createdAt,
        updatedAt: createdWorkspace.updatedAt,
      },
    });
  } catch (error) {
    console.error('Error creating workspace:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error creating workspace',
    });
  }
};

/**
 * @desc    Get all workspaces where authenticated user is a member or owner
 * @route   GET /api/workspaces
 * @access  Private
 */
const getWorkspaces = async (req, res) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized: Authentication required',
      });
    }

    const userId = new mongoose.Types.ObjectId(req.user._id);

    // 1. Retrieve all memberships where user is OWNER or MEMBER
    const memberships = await WorkspaceMember.find({ userId })
      .populate({
        path: 'workspaceId',
        populate: {
          path: 'ownerId',
          select: 'name email',
        },
      })
      .sort({ joinedAt: -1 });

    const memberWorkspaceIds = new Set();
    const workspaces = [];

    // Filter out any orphaned memberships if a workspace was deleted outside normal channels
    for (const m of memberships) {
      if (m.workspaceId) {
        const ws = m.workspaceId;
        memberWorkspaceIds.add(ws._id.toString());
        workspaces.push({
          _id: ws._id,
          name: ws.name,
          description: ws.description,
          owner: ws.ownerId,
          ownerId: ws.ownerId ? (ws.ownerId._id || ws.ownerId) : null,
          role: m.role,
          joinedAt: m.joinedAt,
          createdAt: ws.createdAt,
          updatedAt: ws.updatedAt,
        });
      }
    }

    // 2. Also retrieve any workspaces owned by the user (ownerId == userId)
    // in case a membership record hasn't been backfilled yet
    const unmappedOwnedWorkspaces = await Workspace.find({
      ownerId: userId,
      _id: { $nin: Array.from(memberWorkspaceIds).map((id) => new mongoose.Types.ObjectId(id)) },
    })
      .populate('ownerId', 'name email')
      .sort({ createdAt: -1 });

    for (const ws of unmappedOwnedWorkspaces) {
      workspaces.push({
        _id: ws._id,
        name: ws.name,
        description: ws.description,
        owner: ws.ownerId,
        ownerId: ws.ownerId ? (ws.ownerId._id || ws.ownerId) : null,
        role: 'OWNER',
        joinedAt: ws.createdAt,
        createdAt: ws.createdAt,
        updatedAt: ws.updatedAt,
      });
    }

    console.log(`[Workspace] Fetched ${workspaces.length} workspaces for user ${userId}`);

    return res.json({
      success: true,
      workspaces,
    });
  } catch (error) {
    console.error('Error fetching workspaces:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error fetching workspaces',
    });
  }
};

/**
 * @desc    Get workspace details by ID
 * @route   GET /api/workspaces/:id
 * @access  Private (Workspace Member only)
 */
const getWorkspaceById = async (req, res) => {
  try {
    const workspace = await Workspace.findById(req.workspace._id).populate('ownerId', 'name email');
    const memberCount = await WorkspaceMember.countDocuments({ workspaceId: workspace._id });

    return res.json({
      success: true,
      workspace: {
        _id: workspace._id,
        name: workspace.name,
        description: workspace.description,
        owner: workspace.ownerId,
        ownerId: workspace.ownerId ? workspace.ownerId._id : null,
        role: req.membership.role,
        memberCount,
        createdAt: workspace.createdAt,
        updatedAt: workspace.updatedAt,
      },
    });
  } catch (error) {
    console.error('Error fetching workspace details:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error fetching workspace details',
    });
  }
};

/**
 * @desc    Update workspace details
 * @route   PUT /api/workspaces/:id
 * @access  Private (Workspace Owner only)
 */
const updateWorkspace = async (req, res) => {
  try {
    const { name, description } = req.body;
    const workspace = req.workspace;

    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({
          success: false,
          message: 'Workspace name cannot be empty',
        });
      }
      const trimmedName = name.trim();
      if (trimmedName.length < 2 || trimmedName.length > 50) {
        return res.status(400).json({
          success: false,
          message: 'Workspace name must be between 2 and 50 characters',
        });
      }
      workspace.name = trimmedName;
    }

    if (description !== undefined) {
      if (typeof description !== 'string') {
        return res.status(400).json({
          success: false,
          message: 'Description must be a string',
        });
      }
      const trimmedDesc = description.trim();
      if (trimmedDesc.length > 500) {
        return res.status(400).json({
          success: false,
          message: 'Description cannot exceed 500 characters',
        });
      }
      workspace.description = trimmedDesc;
    }

    const updatedWorkspace = await workspace.save();

    return res.json({
      success: true,
      message: 'Workspace updated successfully',
      workspace: {
        _id: updatedWorkspace._id,
        name: updatedWorkspace.name,
        description: updatedWorkspace.description,
        ownerId: updatedWorkspace.ownerId,
        role: req.membership.role,
        createdAt: updatedWorkspace.createdAt,
        updatedAt: updatedWorkspace.updatedAt,
      },
    });
  } catch (error) {
    console.error('Error updating workspace:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error updating workspace',
    });
  }
};

/**
 * @desc    Delete workspace and cascade cleanup
 * @route   DELETE /api/workspaces/:id
 * @access  Private (Workspace Owner only)
 */
const deleteWorkspace = async (req, res) => {
  try {
    const workspaceId = req.workspace._id;

    // Remove workspace
    await Workspace.findByIdAndDelete(workspaceId);

    // Consistently remove all associated WorkspaceMember, Invitation, File, and Message records
    await Promise.all([
      WorkspaceMember.deleteMany({ workspaceId }),
      Invitation.deleteMany({ workspaceId }),
      File.deleteMany({ workspaceId }),
      Message.deleteMany({ workspaceId }),
    ]);

    return res.json({
      success: true,
      message: 'Workspace and all associated memberships and invitations deleted successfully',
    });
  } catch (error) {
    console.error('Error deleting workspace:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error deleting workspace',
    });
  }
};

module.exports = {
  createWorkspace,
  getWorkspaces,
  getWorkspaceById,
  updateWorkspace,
  deleteWorkspace,
};
