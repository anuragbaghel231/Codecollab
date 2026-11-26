const mongoose = require('mongoose');
const File = require('../models/File');
const WorkspaceMember = require('../models/WorkspaceMember');
const {
  validateParentFolder,
  checkSiblingConflict,
  deleteItemAndDescendants,
} = require('../services/fileService');

/**
 * Validates a file/folder name string.
 * @param {string} name
 * @returns {{ valid: boolean, error?: string, trimmedName?: string }}
 */
const validateName = (name) => {
  if (name === undefined || name === null || typeof name !== 'string') {
    return { valid: false, error: 'Name must be a non-empty string' };
  }
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return { valid: false, error: 'Name cannot be empty or whitespace' };
  }
  if (trimmed.length > 255) {
    return { valid: false, error: 'Name cannot exceed 255 characters' };
  }
  if (trimmed.includes('/') || trimmed.includes('\\')) {
    return { valid: false, error: 'Name cannot contain path separators ("/" or "\\")' };
  }
  if (trimmed === '.' || trimmed === '..') {
    return { valid: false, error: 'Name cannot be "." or ".."' };
  }
  return { valid: true, trimmedName: trimmed };
};

/**
 * Strips content from folder objects for clean API responses.
 * @param {Object} fileDoc
 * @returns {Object}
 */
const sanitizeFileResponse = (fileDoc) => {
  const obj = fileDoc.toObject ? fileDoc.toObject() : { ...fileDoc };
  if (obj.type === 'FOLDER') {
    delete obj.content;
  }
  return obj;
};

/**
 * @desc    List all files and folders in a workspace
 * @route   GET /api/workspaces/:id/files
 * @access  Private (Workspace Member or Owner)
 */
const getWorkspaceFiles = async (req, res) => {
  try {
    const workspaceId = req.workspace._id;

    const files = await File.find({ workspaceId }).sort({ type: -1, name: 1 });

    const sanitizedFiles = files.map(sanitizeFileResponse);

    return res.json({
      success: true,
      files: sanitizedFiles,
    });
  } catch (error) {
    console.error('Error fetching workspace files:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error fetching workspace files',
    });
  }
};

/**
 * @desc    Create a new file or folder in a workspace
 * @route   POST /api/workspaces/:id/files
 * @access  Private (Workspace Member or Owner)
 */
const createFileOrFolder = async (req, res) => {
  try {
    const workspaceId = req.workspace._id;
    const { name, type, parentId, content } = req.body;

    // Validate type
    if (!type || !['FILE', 'FOLDER'].includes(type)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid type. Type must be either FILE or FOLDER',
      });
    }

    // Validate name
    const nameValidation = validateName(name);
    if (!nameValidation.valid) {
      return res.status(400).json({
        success: false,
        message: nameValidation.error,
      });
    }
    const trimmedName = nameValidation.trimmedName;

    // Validate folder content prohibition
    if (type === 'FOLDER' && content !== undefined && content !== null && content !== '') {
      return res.status(400).json({
        success: false,
        message: 'Folder documents cannot have content',
      });
    }

    // Validate parent folder if specified
    if (parentId) {
      try {
        await validateParentFolder(workspaceId, parentId);
      } catch (parentError) {
        return res.status(parentError.statusCode || 400).json({
          success: false,
          message: parentError.message,
        });
      }
    }

    // Check sibling duplicate name
    try {
      await checkSiblingConflict(workspaceId, parentId || null, trimmedName);
    } catch (conflictError) {
      return res.status(conflictError.statusCode || 409).json({
        success: false,
        message: conflictError.message,
      });
    }

    // Create file/folder document
    const file = await File.create({
      workspaceId,
      parentId: parentId || null,
      name: trimmedName,
      type,
      content: type === 'FILE' ? (typeof content === 'string' ? content : '') : undefined,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    return res.status(201).json({
      success: true,
      file: sanitizeFileResponse(file),
    });
  } catch (error) {
    console.error('Error creating file or folder:', error);
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'A file or folder with this name already exists in this folder',
      });
    }
    return res.status(500).json({
      success: false,
      message: 'Internal server error creating file or folder',
    });
  }
};

/**
 * @desc    Get a single file by ID
 * @route   GET /api/files/:fileId
 * @access  Private (Workspace Member or Owner)
 */
const getFileById = async (req, res) => {
  try {
    const { fileId } = req.params;

    const file = await File.findById(fileId);
    if (!file) {
      return res.status(404).json({
        success: false,
        message: 'File not found',
      });
    }

    // Verify workspace membership for the file's workspace
    const membership = await WorkspaceMember.findOne({
      workspaceId: file.workspaceId,
      userId: req.user._id,
    });

    if (!membership) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: You are not a member of this workspace',
      });
    }

    return res.json({
      success: true,
      file: sanitizeFileResponse(file),
    });
  } catch (error) {
    console.error('Error fetching file:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error fetching file',
    });
  }
};

/**
 * @desc    Rename a file/folder or update file content
 * @route   PUT /api/files/:fileId
 * @access  Private (Workspace Member or Owner)
 */
const updateFile = async (req, res) => {
  try {
    const { fileId } = req.params;
    const { name, content } = req.body;

    const file = await File.findById(fileId);
    if (!file) {
      return res.status(404).json({
        success: false,
        message: 'File not found',
      });
    }

    // Verify workspace membership
    const membership = await WorkspaceMember.findOne({
      workspaceId: file.workspaceId,
      userId: req.user._id,
    });

    if (!membership) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: You are not a member of this workspace',
      });
    }

    if (name === undefined && content === undefined) {
      return res.status(400).json({
        success: false,
        message: 'No valid fields provided for update (name or content)',
      });
    }

    // Handle Rename
    if (name !== undefined) {
      const nameValidation = validateName(name);
      if (!nameValidation.valid) {
        return res.status(400).json({
          success: false,
          message: nameValidation.error,
        });
      }
      const trimmedName = nameValidation.trimmedName;

      // Check sibling uniqueness excluding current file
      try {
        await checkSiblingConflict(file.workspaceId, file.parentId, trimmedName, file._id);
      } catch (conflictError) {
        return res.status(conflictError.statusCode || 409).json({
          success: false,
          message: conflictError.message,
        });
      }

      file.name = trimmedName;
    }

    // Handle Content Update
    if (content !== undefined) {
      if (file.type === 'FOLDER') {
        return res.status(400).json({
          success: false,
          message: 'Cannot save content to a folder document',
        });
      }
      if (typeof content !== 'string') {
        return res.status(400).json({
          success: false,
          message: 'Content must be a string',
        });
      }
      file.content = content;
    }

    file.updatedBy = req.user._id;
    await file.save();

    return res.json({
      success: true,
      message: 'File updated successfully',
      file: sanitizeFileResponse(file),
    });
  } catch (error) {
    console.error('Error updating file:', error);
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'A file or folder with this name already exists in this folder',
      });
    }
    return res.status(500).json({
      success: false,
      message: 'Internal server error updating file',
    });
  }
};

/**
 * @desc    Delete a file or recursively delete a folder and its descendants
 * @route   DELETE /api/files/:fileId
 * @access  Private (Workspace Member or Owner)
 */
const deleteFile = async (req, res) => {
  try {
    const { fileId } = req.params;

    const file = await File.findById(fileId);
    if (!file) {
      return res.status(404).json({
        success: false,
        message: 'File not found',
      });
    }

    // Verify workspace membership
    const membership = await WorkspaceMember.findOne({
      workspaceId: file.workspaceId,
      userId: req.user._id,
    });

    if (!membership) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: You are not a member of this workspace',
      });
    }

    const { deletedCount, type } = await deleteItemAndDescendants(file.workspaceId, file);

    return res.json({
      success: true,
      message: `${type === 'FOLDER' ? 'Folder and all descendants' : 'File'} deleted successfully`,
      deletedCount,
    });
  } catch (error) {
    console.error('Error deleting file:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error deleting file',
    });
  }
};

module.exports = {
  getWorkspaceFiles,
  createFileOrFolder,
  getFileById,
  updateFile,
  deleteFile,
};
