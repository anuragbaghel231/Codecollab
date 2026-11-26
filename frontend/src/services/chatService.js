import api from './api';

/**
 * Chat Service (Phase 8)
 * Handles REST API communication for workspace chat message history.
 */

/**
 * Fetch chat message history for a workspace.
 * 
 * @param {string} workspaceId - The MongoDB ObjectId of the workspace
 * @param {object} [params] - Optional query parameters
 * @param {number} [params.limit=50] - Maximum messages to retrieve (1-100)
 * @param {string} [params.before] - Cursor ISO date string for pagination
 * @returns {Promise<{ success: boolean, count: number, messages: Array }>}
 */
export const getWorkspaceMessages = async (workspaceId, params = {}) => {
  const response = await api.get(`/workspaces/${workspaceId}/messages`, {
    params,
  });
  return response.data;
};

export default {
  getWorkspaceMessages,
};
