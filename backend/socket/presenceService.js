/**
 * In-Memory Presence Service for CodeCollab (Phase 7)
 * 
 * Manages per-workspace user presence, multi-tab socket connections,
 * active file tracking (VIEWING vs EDITING), and code typing indicators.
 *
 * Data Structure:
 * - workspaces: Map<workspaceId, Map<userId, {
 *     user: { _id, name, email },
 *     socketIds: Set<socketId>
 *   }>>
 *
 * - socketPresence: Map<socketId, Map<workspaceId, {
 *     activeFile: { fileId, fileName, status } | null,
 *     isTyping: boolean,
 *     typingFileId: string | null,
 *     typingTimer: NodeJS.Timeout | null
 *   }>>
 */

class PresenceService {
  constructor() {
    // Map<workspaceId, Map<userId, { user, socketIds: Set<socketId> }>>
    this.workspaces = new Map();

    // Map<socketId, Map<workspaceId, { activeFile, isTyping, typingFileId, typingTimer }>>
    this.socketPresence = new Map();

    // Map<workspaceId, Map<userId, { socketId, userName, timer }>>
    this.chatTyping = new Map();
  }

  /**
   * Add a socket connection for a user in a workspace.
   * Handles multi-tab support:
   * - If this is the user's first socket in this workspace, marks them online.
   * - If the user already has another socket connected, adds socket without duplicate online event.
   *
   * @param {string} workspaceId
   * @param {{ _id: string, name: string, email: string }} user
   * @param {string} socketId
   * @returns {{ isFirstSocket: boolean, snapshot: Array<object> }}
   */
  addUserSocket(workspaceId, user, socketId) {
    const wsId = workspaceId.toString();
    const uId = user._id.toString();

    if (!this.workspaces.has(wsId)) {
      this.workspaces.set(wsId, new Map());
    }

    const wsUsers = this.workspaces.get(wsId);
    let isFirstSocket = false;

    if (!wsUsers.has(uId)) {
      isFirstSocket = true;
      wsUsers.set(uId, {
        user: {
          _id: uId,
          name: user.name,
          email: user.email,
        },
        socketIds: new Set([socketId]),
      });
    } else {
      const userEntry = wsUsers.get(uId);
      userEntry.socketIds.add(socketId);
    }

    // Register socket presence map for this workspace
    if (!this.socketPresence.has(socketId)) {
      this.socketPresence.set(socketId, new Map());
    }
    const socketWsMap = this.socketPresence.get(socketId);
    if (!socketWsMap.has(wsId)) {
      socketWsMap.set(wsId, {
        activeFile: null,
        isTyping: false,
        typingFileId: null,
        typingTimer: null,
      });
    }

    return {
      isFirstSocket,
      snapshot: this.getWorkspacePresenceSnapshot(wsId),
    };
  }

  /**
   * Remove a socket connection for a user in a workspace (e.g. workspace:leave).
   * User is only marked offline if this was their last active socket in this workspace.
   *
   * @param {string} workspaceId
   * @param {string} userId
   * @param {string} socketId
   * @returns {{ isLastSocket: boolean, clearedTyping: boolean, clearedActiveFile: boolean, lastFileId: string | null }}
   */
  removeUserSocket(workspaceId, userId, socketId) {
    const wsId = workspaceId.toString();
    const uId = userId.toString();

    let isLastSocket = false;
    let clearedTyping = false;
    let clearedActiveFile = false;
    let lastFileId = null;

    // Clean up socket's state in this workspace
    if (this.socketPresence.has(socketId)) {
      const socketWsMap = this.socketPresence.get(socketId);
      if (socketWsMap.has(wsId)) {
        const state = socketWsMap.get(wsId);
        if (state.typingTimer) {
          clearTimeout(state.typingTimer);
        }
        if (state.isTyping) {
          clearedTyping = true;
          lastFileId = state.typingFileId;
        }
        if (state.activeFile) {
          clearedActiveFile = true;
          if (!lastFileId) lastFileId = state.activeFile.fileId;
        }
        socketWsMap.delete(wsId);
      }
      if (socketWsMap.size === 0) {
        this.socketPresence.delete(socketId);
      }
    }

    // Update workspace user entry
    if (this.workspaces.has(wsId)) {
      const wsUsers = this.workspaces.get(wsId);
      if (wsUsers.has(uId)) {
        const userEntry = wsUsers.get(uId);
        userEntry.socketIds.delete(socketId);

        if (userEntry.socketIds.size === 0) {
          isLastSocket = true;
          wsUsers.delete(uId);
        }
      }

      // If workspace has no online users, prune workspace map
      if (wsUsers.size === 0) {
        this.workspaces.delete(wsId);
      }
    }

    return {
      isLastSocket,
      clearedTyping,
      clearedActiveFile,
      lastFileId,
    };
  }

  /**
   * Complete disconnect cleanup for a socket (called on socket 'disconnect').
   * Iterates through all workspaces this socket was connected to and cleans up.
   *
   * @param {string} socketId
   * @param {string} userId
   * @returns {Array<{ workspaceId: string, isLastSocket: boolean, clearedTyping: boolean, clearedActiveFile: boolean, lastFileId: string | null }>}
   */
  handleDisconnect(socketId, userId) {
    const results = [];
    if (!this.socketPresence.has(socketId)) return results;

    const socketWsMap = this.socketPresence.get(socketId);
    const workspaceIds = Array.from(socketWsMap.keys());

    for (const wsId of workspaceIds) {
      const res = this.removeUserSocket(wsId, userId, socketId);
      results.push({
        workspaceId: wsId,
        ...res,
      });
    }

    this.socketPresence.delete(socketId);
    return results;
  }

  /**
   * Set active file for a socket in a workspace.
   * Status defaults to 'VIEWING'.
   */
  setActiveFile(workspaceId, socketId, fileId, fileName, status = 'VIEWING') {
    const wsId = workspaceId.toString();
    if (!this.socketPresence.has(socketId)) return false;

    const socketWsMap = this.socketPresence.get(socketId);
    if (!socketWsMap.has(wsId)) return false;

    const state = socketWsMap.get(wsId);

    // If changing files, clear existing typing timer if any
    if (state.activeFile && state.activeFile.fileId !== fileId.toString()) {
      if (state.typingTimer) {
        clearTimeout(state.typingTimer);
        state.typingTimer = null;
      }
      state.isTyping = false;
      state.typingFileId = null;
    }

    state.activeFile = {
      fileId: fileId.toString(),
      fileName,
      status: status === 'EDITING' ? 'EDITING' : 'VIEWING',
    };

    return true;
  }

  /**
   * Clear active file for a socket in a workspace (file:inactive).
   */
  clearActiveFile(workspaceId, socketId) {
    const wsId = workspaceId.toString();
    if (!this.socketPresence.has(socketId)) return { success: false, wasTyping: false };

    const socketWsMap = this.socketPresence.get(socketId);
    if (!socketWsMap.has(wsId)) return { success: false, wasTyping: false };

    const state = socketWsMap.get(wsId);
    let wasTyping = false;
    let previousFileId = null;

    if (state.typingTimer) {
      clearTimeout(state.typingTimer);
      state.typingTimer = null;
    }
    if (state.isTyping) {
      wasTyping = true;
      previousFileId = state.typingFileId;
    }

    state.activeFile = null;
    state.isTyping = false;
    state.typingFileId = null;

    return {
      success: true,
      wasTyping,
      previousFileId,
    };
  }

  /**
   * Update editor focus/blur status ('EDITING' or 'VIEWING').
   */
  setEditorStatus(workspaceId, socketId, fileId, status) {
    const wsId = workspaceId.toString();
    if (!this.socketPresence.has(socketId)) return { success: false, wasTyping: false };

    const socketWsMap = this.socketPresence.get(socketId);
    if (!socketWsMap.has(wsId)) return { success: false, wasTyping: false };

    const state = socketWsMap.get(wsId);
    let wasTyping = false;

    if (state.activeFile) {
      state.activeFile.status = status === 'EDITING' ? 'EDITING' : 'VIEWING';
    }

    // If blur and was typing, cancel typing
    if (status === 'VIEWING' && state.isTyping) {
      if (state.typingTimer) {
        clearTimeout(state.typingTimer);
        state.typingTimer = null;
      }
      state.isTyping = false;
      state.typingFileId = null;
      wasTyping = true;
    }

    return {
      success: true,
      wasTyping,
    };
  }

  /**
   * Start typing for a socket in a workspace with a server safeguard timer (5s).
   */
  startTyping(workspaceId, socketId, fileId, fileName, onExpire) {
    const wsId = workspaceId.toString();
    if (!this.socketPresence.has(socketId)) return false;

    const socketWsMap = this.socketPresence.get(socketId);
    if (!socketWsMap.has(wsId)) return false;

    const state = socketWsMap.get(wsId);

    // Reset existing timer if running
    if (state.typingTimer) {
      clearTimeout(state.typingTimer);
      state.typingTimer = null;
    }

    state.isTyping = true;
    state.typingFileId = fileId.toString();

    // Ensure activeFile is marked EDITING
    if (state.activeFile) {
      state.activeFile.status = 'EDITING';
    }

    // 5-second server-side expiry safeguard
    state.typingTimer = setTimeout(() => {
      state.isTyping = false;
      state.typingFileId = null;
      state.typingTimer = null;
      if (typeof onExpire === 'function') {
        onExpire();
      }
    }, 5000);

    return true;
  }

  /**
   * Stop typing for a socket in a workspace.
   */
  stopTyping(workspaceId, socketId, fileId) {
    const wsId = workspaceId.toString();
    if (!this.socketPresence.has(socketId)) return false;

    const socketWsMap = this.socketPresence.get(socketId);
    if (!socketWsMap.has(wsId)) return false;

    const state = socketWsMap.get(wsId);

    if (state.typingTimer) {
      clearTimeout(state.typingTimer);
      state.typingTimer = null;
    }

    state.isTyping = false;
    state.typingFileId = null;

    return true;
  }

  /**
   * Returns aggregated active file & typing info for a user in a workspace.
   * If user has multiple sockets, prioritizes 'EDITING' over 'VIEWING', and true typing.
   */
  getUserPresenceInWorkspace(workspaceId, userId) {
    const wsId = workspaceId.toString();
    const uId = userId.toString();

    if (!this.workspaces.has(wsId)) return null;
    const wsUsers = this.workspaces.get(wsId);
    if (!wsUsers.has(uId)) return null;

    const userEntry = wsUsers.get(uId);
    let activeFile = null;
    let isTyping = false;
    let typingFileId = null;

    for (const socketId of userEntry.socketIds) {
      const socketWsMap = this.socketPresence.get(socketId);
      if (!socketWsMap || !socketWsMap.has(wsId)) continue;

      const state = socketWsMap.get(wsId);
      if (state.activeFile) {
        if (!activeFile || state.activeFile.status === 'EDITING') {
          activeFile = state.activeFile;
        }
      }
      if (state.isTyping) {
        isTyping = true;
        typingFileId = state.typingFileId;
      }
    }

    return {
      userId: uId,
      name: userEntry.user.name,
      email: userEntry.user.email,
      isOnline: true,
      activeFile,
      isTyping,
      typingFileId,
    };
  }

  /**
   * Generate current presence snapshot for all users in a workspace.
   * @param {string} workspaceId
   * @returns {Array<object>}
   */
  getWorkspacePresenceSnapshot(workspaceId) {
    const wsId = workspaceId.toString();
    if (!this.workspaces.has(wsId)) return [];

    const wsUsers = this.workspaces.get(wsId);
    const snapshot = [];

    for (const [userId] of wsUsers.entries()) {
      const userPres = this.getUserPresenceInWorkspace(wsId, userId);
      if (userPres) {
        snapshot.push(userPres);
      }
    }

    return snapshot;
  }

  /**
   * Start chat typing indicator for a user in a workspace.
   * Safeguard timer auto-clears typing after 5 seconds if no stop event arrives.
   */
  startChatTyping(workspaceId, userId, socketId, userName, onExpire) {
    const wsId = workspaceId.toString();
    const uId = userId.toString();

    if (!this.chatTyping.has(wsId)) {
      this.chatTyping.set(wsId, new Map());
    }

    const wsTyping = this.chatTyping.get(wsId);
    if (wsTyping.has(uId)) {
      const existing = wsTyping.get(uId);
      if (existing.timer) {
        clearTimeout(existing.timer);
      }
    }

    const timer = setTimeout(() => {
      wsTyping.delete(uId);
      if (typeof onExpire === 'function') {
        onExpire();
      }
    }, 5000);

    wsTyping.set(uId, { socketId, userName, timer });
    return true;
  }

  /**
   * Stop chat typing indicator for a user in a workspace.
   */
  stopChatTyping(workspaceId, userId) {
    const wsId = workspaceId.toString();
    const uId = userId.toString();

    if (!this.chatTyping.has(wsId)) return false;
    const wsTyping = this.chatTyping.get(wsId);
    if (!wsTyping.has(uId)) return false;

    const entry = wsTyping.get(uId);
    if (entry.timer) {
      clearTimeout(entry.timer);
    }
    wsTyping.delete(uId);
    return true;
  }

  /**
   * Clean up chat typing for a socket when it leaves or disconnects.
   * Returns array of { workspaceId, userId, userName } that were cleared.
   */
  clearChatTypingForSocket(socketId, userId) {
    const results = [];
    const uId = userId?.toString();

    for (const [wsId, wsTyping] of this.chatTyping.entries()) {
      if (uId && wsTyping.has(uId)) {
        const entry = wsTyping.get(uId);
        if (entry.socketId === socketId) {
          if (entry.timer) clearTimeout(entry.timer);
          wsTyping.delete(uId);
          results.push({ workspaceId: wsId, userId: uId, userName: entry.userName });
        }
      }
    }

    return results;
  }

  /**
   * Reset in-memory presence state (useful for tests).
   */
  reset() {
    for (const [, socketWsMap] of this.socketPresence.entries()) {
      for (const [, state] of socketWsMap.entries()) {
        if (state.typingTimer) {
          clearTimeout(state.typingTimer);
        }
      }
    }
    for (const [, wsTyping] of this.chatTyping.entries()) {
      for (const [, entry] of wsTyping.entries()) {
        if (entry.timer) clearTimeout(entry.timer);
      }
    }
    this.workspaces.clear();
    this.socketPresence.clear();
    this.chatTyping.clear();
  }
}

// Singleton instance
const presenceService = new PresenceService();

module.exports = presenceService;
