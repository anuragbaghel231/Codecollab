const mongoose = require('mongoose');
const Workspace = require('../models/Workspace');
const WorkspaceMember = require('../models/WorkspaceMember');

/**
 * Middleware to validate MongoDB ObjectId route parameters.
 * @param {string} paramName - Name of parameter to validate, default 'id'
 */
const validateObjectId = (paramName = 'id') => (req, res, next) => {
  const id = req.params[paramName];
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({
      success: false,
      message: `Invalid ${paramName} format`,
    });
  }
  next();
};

/**
 * Middleware to ensure the authenticated user is a member of the workspace.
 * Attaches `req.workspace` and `req.membership` to the request.
 */
const requireWorkspaceMember = async (req, res, next) => {
  try {
    const workspaceId = req.params.id || req.params.workspaceId;

    if (!mongoose.Types.ObjectId.isValid(workspaceId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid workspace ID format',
      });
    }

    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) {
      return res.status(404).json({
        success: false,
        message: 'Workspace not found',
      });
    }

    const membership = await WorkspaceMember.findOne({
      workspaceId,
      userId: req.user._id,
    });

    if (!membership) {
      // Safe fallback: if user is the direct owner of the workspace, grant OWNER membership
      if (workspace.ownerId && workspace.ownerId.toString() === req.user._id.toString()) {
        req.workspace = workspace;
        req.membership = {
          workspaceId: workspace._id,
          userId: req.user._id,
          role: 'OWNER',
        };
        return next();
      }

      return res.status(403).json({
        success: false,
        message: 'Access denied: You are not a member of this workspace',
      });
    }

    req.workspace = workspace;
    req.membership = membership;
    next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Internal server error checking workspace membership',
    });
  }
};

/**
 * Middleware to ensure the authenticated user is the OWNER of the workspace.
 * Expects requireWorkspaceMember to have run previously, or fetches membership if needed.
 */
const requireWorkspaceOwner = async (req, res, next) => {
  try {
    if (req.membership) {
      if (req.membership.role !== 'OWNER') {
        return res.status(403).json({
          success: false,
          message: 'Access denied: Only the workspace owner can perform this action',
        });
      }
      return next();
    }

    const workspaceId = req.params.id || req.params.workspaceId;
    if (!mongoose.Types.ObjectId.isValid(workspaceId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid workspace ID format',
      });
    }

    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) {
      return res.status(404).json({
        success: false,
        message: 'Workspace not found',
      });
    }

    const membership = await WorkspaceMember.findOne({
      workspaceId,
      userId: req.user._id,
    });

    const isDirectOwner = workspace.ownerId && workspace.ownerId.toString() === req.user._id.toString();
    const isMemberOwner = membership && membership.role === 'OWNER';

    if (!isDirectOwner && !isMemberOwner) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: Only the workspace owner can perform this action',
      });
    }

    req.workspace = workspace;
    req.membership = membership || {
      workspaceId: workspace._id,
      userId: req.user._id,
      role: 'OWNER',
    };
    next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Internal server error checking owner permission',
    });
  }
};

module.exports = {
  validateObjectId,
  requireWorkspaceMember,
  requireWorkspaceOwner,
};
