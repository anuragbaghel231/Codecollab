import api from './api';

/**
 * Service to manage workspace files and folders.
 */
export const fileService = {
  /**
   * Fetch all files and folders in a workspace.
   * @param {string} workspaceId
   * @returns {Promise<Array>} List of file and folder documents
   */
  getWorkspaceFiles: async (workspaceId) => {
    const response = await api.get(`/workspaces/${workspaceId}/files`);
    return response.data.files || [];
  },

  /**
   * Create a file or folder in a workspace.
   * @param {string} workspaceId
   * @param {Object} data { name, type: 'FILE' | 'FOLDER', parentId?: string | null, content?: string }
   * @returns {Promise<Object>} Created file or folder document
   */
  createFileOrFolder: async (workspaceId, data) => {
    const response = await api.post(`/workspaces/${workspaceId}/files`, data);
    return response.data.file;
  },

  /**
   * Get an individual file by ID (includes content for FILE documents).
   * @param {string} fileId
   * @returns {Promise<Object>} File document
   */
  getFileById: async (fileId) => {
    const response = await api.get(`/files/${fileId}`);
    return response.data.file;
  },

  /**
   * Rename a file or folder, or update file content.
   * @param {string} fileId
   * @param {Object} data { name?: string, content?: string }
   * @returns {Promise<Object>} Updated file document
   */
  updateFile: async (fileId, data) => {
    const response = await api.put(`/files/${fileId}`, data);
    return response.data.file;
  },

  /**
   * Delete a file or folder (recursively removes folder descendants).
   * @param {string} fileId
   * @returns {Promise<Object>} Result with deletedCount
   */
  deleteFile: async (fileId) => {
    const response = await api.delete(`/files/${fileId}`);
    return response.data;
  },
};

export default fileService;
