const mongoose = require('mongoose');
const File = require('../models/File');

/**
 * Validates that the provided parentId represents a valid FOLDER
 * within the specified workspace.
 *
 * @param {string|mongoose.Types.ObjectId} workspaceId
 * @param {string|mongoose.Types.ObjectId|null} parentId
 * @returns {Promise<Object|null>} The parent folder document, or null if parentId is not provided.
 */
const validateParentFolder = async (workspaceId, parentId) => {
  if (!parentId) {
    return null;
  }

  if (!mongoose.Types.ObjectId.isValid(parentId)) {
    const error = new Error('Invalid parent folder ID format');
    error.statusCode = 400;
    throw error;
  }

  const parent = await File.findById(parentId);

  if (!parent) {
    const error = new Error('Parent folder not found');
    error.statusCode = 404;
    throw error;
  }

  if (parent.workspaceId.toString() !== workspaceId.toString()) {
    const error = new Error('Parent folder belongs to a different workspace');
    error.statusCode = 400;
    throw error;
  }

  if (parent.type !== 'FOLDER') {
    const error = new Error('Parent item must be a FOLDER, not a FILE');
    error.statusCode = 400;
    throw error;
  }

  return parent;
};

/**
 * Checks if a sibling file or folder already exists with the same name
 * under the specified parent folder within the workspace.
 *
 * @param {string|mongoose.Types.ObjectId} workspaceId
 * @param {string|mongoose.Types.ObjectId|null} parentId
 * @param {string} name
 * @param {string|mongoose.Types.ObjectId|null} excludeId - ID to exclude (for rename operations)
 */
const checkSiblingConflict = async (workspaceId, parentId, name, excludeId = null) => {
  const normalizedName = name.trim();
  const escaped = normalizedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const query = {
    workspaceId,
    parentId: parentId || null,
    name: { $regex: new RegExp(`^${escaped}$`, 'i') },
  };

  if (excludeId) {
    query._id = { $ne: excludeId };
  }

  const existing = await File.findOne(query);

  if (existing) {
    const error = new Error(`An item named "${normalizedName}" already exists in this folder`);
    error.statusCode = 409;
    throw error;
  }
};

/**
 * Retrieves all descendant IDs (including the folder itself) for a given folder
 * using Breadth-First Search (BFS).
 *
 * @param {string|mongoose.Types.ObjectId} workspaceId
 * @param {string|mongoose.Types.ObjectId} folderId
 * @returns {Promise<Array<mongoose.Types.ObjectId>>}
 */
const getDescendantIds = async (workspaceId, folderId) => {
  const descendantIds = [folderId];
  const queue = [folderId];

  while (queue.length > 0) {
    const currentParentId = queue.shift();
    const children = await File.find({
      workspaceId,
      parentId: currentParentId,
    }).select('_id type');

    for (const child of children) {
      descendantIds.push(child._id);
      if (child.type === 'FOLDER') {
        queue.push(child._id);
      }
    }
  }

  return descendantIds;
};

/**
 * Deletes a file or folder. If the item is a folder, recursively deletes
 * the folder and all its descendants.
 *
 * @param {string|mongoose.Types.ObjectId} workspaceId
 * @param {Object} file - The file/folder Mongoose document
 * @returns {Promise<{ deletedCount: number, type: string }>}
 */
const deleteItemAndDescendants = async (workspaceId, file) => {
  if (file.type === 'FILE') {
    await File.deleteOne({ _id: file._id, workspaceId });
    return { deletedCount: 1, type: 'FILE' };
  }

  // Recursive deletion for FOLDER
  const allIds = await getDescendantIds(workspaceId, file._id);
  const result = await File.deleteMany({
    _id: { $in: allIds },
    workspaceId,
  });

  return { deletedCount: result.deletedCount, type: 'FOLDER' };
};

module.exports = {
  validateParentFolder,
  checkSiblingConflict,
  getDescendantIds,
  deleteItemAndDescendants,
};
