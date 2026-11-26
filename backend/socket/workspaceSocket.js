const mongoose = require('mongoose');
const Workspace = require('../models/Workspace');
const WorkspaceMember = require('../models/WorkspaceMember');
const File = require('../models/File');
const Message = require('../models/Message');
const presenceService = require('./presenceService');

/**
 * Register workspace-specific Socket.IO event handlers (Phases 6 & 7).
 * 
 * Enforces room isolation using strict naming format: `workspace:<workspaceId>`
 * Handles online presence tracking, multi-tab support, active file tracking,
 * editor focus/blur, and code typing indicators.
 *
 * @param {import('socket.io').Server} io - Socket.IO server instance
 * @param {import('socket.io').Socket} socket - Authenticated socket instance
 */
const registerWorkspaceHandlers = (io, socket) => {
  const user = socket.data.user;

  /**
   * Helper to validate that socket is authenticated and inside the requested workspace room.
   */
  const validateWorkspaceAccess = async (workspaceId) => {
    if (!user || !user._id) {
      return { valid: false, message: 'Unauthorized: Authentication required' };
    }
    if (!workspaceId) {
      return { valid: false, message: 'Workspace ID is required' };
    }
    if (!mongoose.Types.ObjectId.isValid(workspaceId)) {
      return { valid: false, message: 'Invalid workspace ID format' };
    }
    const roomName = `workspace:${workspaceId}`;
    if (!socket.rooms.has(roomName)) {
      return { valid: false, message: 'Forbidden: Must join workspace room before publishing events' };
    }
    return { valid: true, roomName };
  };

  /**
   * Helper to validate that a file exists, belongs to the workspace, and is a FILE.
   */
  const validateWorkspaceFile = async (workspaceId, fileId) => {
    if (!fileId) {
      return { valid: false, message: 'File ID is required' };
    }
    if (!mongoose.Types.ObjectId.isValid(fileId)) {
      return { valid: false, message: 'Invalid file ID format' };
    }

    const file = await File.findOne({ _id: fileId, workspaceId });
    if (!file) {
      return { valid: false, message: 'File not found in this workspace' };
    }
    if (file.type !== 'FILE') {
      return { valid: false, message: 'Cannot set a folder as active code file' };
    }

    return { valid: true, file };
  };

  /**
   * 1. workspace:join
   * Payload: { workspaceId: string }
   * Callback: ack({ success: boolean, message: string, workspaceId?: string, role?: string })
   */
  socket.on('workspace:join', async (payload, callback) => {
    const ack = typeof callback === 'function' ? callback : () => {};

    try {
      if (!user || !user._id) {
        return ack({
          success: false,
          message: 'Unauthorized: Authentication required',
        });
      }

      const workspaceId = payload?.workspaceId;
      if (!workspaceId) {
        return ack({
          success: false,
          message: 'Workspace ID is required',
        });
      }

      if (!mongoose.Types.ObjectId.isValid(workspaceId)) {
        return ack({
          success: false,
          message: 'Invalid workspace ID format',
        });
      }

      // Check if workspace exists
      const workspace = await Workspace.findById(workspaceId);
      if (!workspace) {
        return ack({
          success: false,
          message: 'Workspace not found',
        });
      }

      // Authorize membership against WorkspaceMember collection
      const membership = await WorkspaceMember.findOne({
        workspaceId,
        userId: user._id,
      });

      if (!membership) {
        return ack({
          success: false,
          message: 'You are not a member of this workspace',
        });
      }

      // Server-generated room name
      const roomName = `workspace:${workspaceId}`;
      await socket.join(roomName);

      // Presence management (Phase 7):
      const { isFirstSocket, snapshot } = presenceService.addUserSocket(workspaceId, user, socket.id);

      // Send initial presence snapshot to this newly joined socket
      socket.emit('presence:state', {
        workspaceId,
        users: snapshot,
      });

      // Broadcast user-online only if this is their first active socket in this workspace
      if (isFirstSocket) {
        socket.to(roomName).emit('presence:user-online', {
          workspaceId,
          user: {
            userId: user._id,
            name: user.name,
            email: user.email,
            isOnline: true,
          },
        });
      }

      console.log(`[Workspace Socket] User ${user._id} (${user.email}) joined room ${roomName} [Socket: ${socket.id}]`);

      return ack({
        success: true,
        message: 'Joined workspace successfully',
        workspaceId,
        role: membership.role,
      });
    } catch (error) {
      console.error(`[Workspace Socket] Error joining workspace: ${error.message}`);
      return ack({
        success: false,
        message: 'Internal server error joining workspace',
      });
    }
  });

  /**
   * 2. workspace:leave
   * Payload: { workspaceId: string }
   * Callback: ack({ success: boolean, message: string, workspaceId?: string })
   */
  socket.on('workspace:leave', async (payload, callback) => {
    const ack = typeof callback === 'function' ? callback : () => {};

    try {
      const workspaceId = payload?.workspaceId;
      if (!workspaceId) {
        return ack({
          success: false,
          message: 'Workspace ID is required',
        });
      }

      if (!mongoose.Types.ObjectId.isValid(workspaceId)) {
        return ack({
          success: false,
          message: 'Invalid workspace ID format',
        });
      }

      const roomName = `workspace:${workspaceId}`;
      await socket.leave(roomName);

      // Presence cleanup
      if (user && user._id) {
        const { isLastSocket, clearedTyping, clearedActiveFile, lastFileId } =
          presenceService.removeUserSocket(workspaceId, user._id, socket.id);

        if (clearedTyping) {
          socket.to(roomName).emit('presence:typing', {
            workspaceId,
            userId: user._id,
            userName: user.name,
            fileId: lastFileId,
            isTyping: false,
          });
        }

        if (clearedActiveFile) {
          socket.to(roomName).emit('presence:active-file', {
            workspaceId,
            userId: user._id,
            userName: user.name,
            fileId: null,
            fileName: null,
            status: 'IDLE',
          });
        }

        if (isLastSocket) {
          socket.to(roomName).emit('presence:user-offline', {
            workspaceId,
            userId: user._id,
          });
        }

        // Clean up chat typing if active in this workspace
        presenceService.stopChatTyping(workspaceId, user._id);
        socket.to(roomName).emit('chat:typing', {
          workspaceId,
          userId: user._id,
          userName: user.name,
          isTyping: false,
        });
      }

      console.log(`[Workspace Socket] User ${user?._id || 'Unknown'} left room ${roomName} [Socket: ${socket.id}]`);

      return ack({
        success: true,
        message: 'Left workspace successfully',
        workspaceId,
      });
    } catch (error) {
      console.error(`[Workspace Socket] Error leaving workspace: ${error.message}`);
      return ack({
        success: false,
        message: 'Internal server error leaving workspace',
      });
    }
  });

  /**
   * 3. file:active
   * Payload: { workspaceId: string, fileId: string }
   */
  socket.on('file:active', async (payload, callback) => {
    const ack = typeof callback === 'function' ? callback : () => {};

    try {
      const { workspaceId, fileId } = payload || {};
      const access = await validateWorkspaceAccess(workspaceId);
      if (!access.valid) return ack({ success: false, message: access.message });

      const fileCheck = await validateWorkspaceFile(workspaceId, fileId);
      if (!fileCheck.valid) return ack({ success: false, message: fileCheck.message });

      presenceService.setActiveFile(workspaceId, socket.id, fileCheck.file._id, fileCheck.file.name, 'VIEWING');

      socket.to(access.roomName).emit('presence:active-file', {
        workspaceId,
        userId: user._id,
        userName: user.name,
        fileId: fileCheck.file._id.toString(),
        fileName: fileCheck.file.name,
        status: 'VIEWING',
      });

      return ack({
        success: true,
        fileId: fileCheck.file._id.toString(),
        fileName: fileCheck.file.name,
        status: 'VIEWING',
      });
    } catch (error) {
      console.error(`[Workspace Socket] Error setting active file: ${error.message}`);
      return ack({ success: false, message: 'Internal server error setting active file' });
    }
  });

  /**
   * 4. file:inactive
   * Payload: { workspaceId: string }
   */
  socket.on('file:inactive', async (payload, callback) => {
    const ack = typeof callback === 'function' ? callback : () => {};

    try {
      const { workspaceId } = payload || {};
      const access = await validateWorkspaceAccess(workspaceId);
      if (!access.valid) return ack({ success: false, message: access.message });

      const res = presenceService.clearActiveFile(workspaceId, socket.id);

      if (res.wasTyping) {
        socket.to(access.roomName).emit('presence:typing', {
          workspaceId,
          userId: user._id,
          userName: user.name,
          fileId: res.previousFileId,
          isTyping: false,
        });
      }

      socket.to(access.roomName).emit('presence:active-file', {
        workspaceId,
        userId: user._id,
        userName: user.name,
        fileId: null,
        fileName: null,
        status: 'IDLE',
      });

      return ack({ success: true });
    } catch (error) {
      console.error(`[Workspace Socket] Error clearing active file: ${error.message}`);
      return ack({ success: false, message: 'Internal server error clearing active file' });
    }
  });

  /**
   * 5. editor:focus
   * Payload: { workspaceId: string, fileId: string }
   */
  socket.on('editor:focus', async (payload, callback) => {
    const ack = typeof callback === 'function' ? callback : () => {};

    try {
      const { workspaceId, fileId } = payload || {};
      const access = await validateWorkspaceAccess(workspaceId);
      if (!access.valid) return ack({ success: false, message: access.message });

      const fileCheck = await validateWorkspaceFile(workspaceId, fileId);
      if (!fileCheck.valid) return ack({ success: false, message: fileCheck.message });

      presenceService.setEditorStatus(workspaceId, socket.id, fileCheck.file._id, 'EDITING');

      socket.to(access.roomName).emit('presence:active-file', {
        workspaceId,
        userId: user._id,
        userName: user.name,
        fileId: fileCheck.file._id.toString(),
        fileName: fileCheck.file.name,
        status: 'EDITING',
      });

      return ack({ success: true, status: 'EDITING' });
    } catch (error) {
      console.error(`[Workspace Socket] Error setting editor focus: ${error.message}`);
      return ack({ success: false, message: 'Internal server error setting editor focus' });
    }
  });

  /**
   * 6. editor:blur
   * Payload: { workspaceId: string, fileId: string }
   */
  socket.on('editor:blur', async (payload, callback) => {
    const ack = typeof callback === 'function' ? callback : () => {};

    try {
      const { workspaceId, fileId } = payload || {};
      const access = await validateWorkspaceAccess(workspaceId);
      if (!access.valid) return ack({ success: false, message: access.message });

      const res = presenceService.setEditorStatus(workspaceId, socket.id, fileId, 'VIEWING');

      if (res.wasTyping) {
        socket.to(access.roomName).emit('presence:typing', {
          workspaceId,
          userId: user._id,
          userName: user.name,
          fileId: fileId?.toString(),
          isTyping: false,
        });
      }

      socket.to(access.roomName).emit('presence:active-file', {
        workspaceId,
        userId: user._id,
        userName: user.name,
        fileId: fileId?.toString() || null,
        status: 'VIEWING',
      });

      return ack({ success: true, status: 'VIEWING' });
    } catch (error) {
      console.error(`[Workspace Socket] Error setting editor blur: ${error.message}`);
      return ack({ success: false, message: 'Internal server error setting editor blur' });
    }
  });

  /**
   * 7. editor:typing:start
   * Payload: { workspaceId: string, fileId: string }
   */
  socket.on('editor:typing:start', async (payload, callback) => {
    const ack = typeof callback === 'function' ? callback : () => {};

    try {
      const { workspaceId, fileId } = payload || {};
      const access = await validateWorkspaceAccess(workspaceId);
      if (!access.valid) return ack({ success: false, message: access.message });

      const fileCheck = await validateWorkspaceFile(workspaceId, fileId);
      if (!fileCheck.valid) return ack({ success: false, message: fileCheck.message });

      // Start typing with 5-second server-side safeguard timeout
      presenceService.startTyping(workspaceId, socket.id, fileCheck.file._id, fileCheck.file.name, () => {
        // Expiry safeguard: broadcast typing stop if client failed to emit stop
        io.to(access.roomName).emit('presence:typing', {
          workspaceId,
          userId: user._id,
          userName: user.name,
          fileId: fileCheck.file._id.toString(),
          fileName: fileCheck.file.name,
          isTyping: false,
        });
      });

      socket.to(access.roomName).emit('presence:typing', {
        workspaceId,
        userId: user._id,
        userName: user.name,
        fileId: fileCheck.file._id.toString(),
        fileName: fileCheck.file.name,
        isTyping: true,
      });

      return ack({ success: true });
    } catch (error) {
      console.error(`[Workspace Socket] Error starting typing: ${error.message}`);
      return ack({ success: false, message: 'Internal server error starting typing' });
    }
  });

  /**
   * 8. editor:typing:stop
   * Payload: { workspaceId: string, fileId: string }
   */
  socket.on('editor:typing:stop', async (payload, callback) => {
    const ack = typeof callback === 'function' ? callback : () => {};

    try {
      const { workspaceId, fileId } = payload || {};
      const access = await validateWorkspaceAccess(workspaceId);
      if (!access.valid) return ack({ success: false, message: access.message });

      presenceService.stopTyping(workspaceId, socket.id, fileId);

      socket.to(access.roomName).emit('presence:typing', {
        workspaceId,
        userId: user._id,
        userName: user.name,
        fileId: fileId?.toString(),
        isTyping: false,
      });

      return ack({ success: true });
    } catch (error) {
      console.error(`[Workspace Socket] Error stopping typing: ${error.message}`);
      return ack({ success: false, message: 'Internal server error stopping typing' });
    }
  });

  /**
   * file:code-change (Phase 9: Real-Time Code Synchronization)
   * Payload: { workspaceId: string, fileId: string, content: string }
   * Callback: ack({ success: boolean, fileId?: string, message?: string })
   */
  socket.on('file:code-change', async (payload, callback) => {
    const ack = typeof callback === 'function' ? callback : () => {};

    try {
      const { workspaceId, fileId, content } = payload || {};

      // 1. Verify socket is authenticated and has joined workspace room
      const access = await validateWorkspaceAccess(workspaceId);
      if (!access.valid) return ack({ success: false, message: access.message });

      // 2. Verify file exists, belongs to this workspace, and is a FILE (not FOLDER)
      const fileCheck = await validateWorkspaceFile(workspaceId, fileId);
      if (!fileCheck.valid) return ack({ success: false, message: fileCheck.message });

      // 3. Validate content payload
      if (typeof content !== 'string') {
        return ack({ success: false, message: 'Invalid payload: content must be a string' });
      }

      const MAX_FILE_SIZE = 500000; // 500KB safety limit
      if (content.length > MAX_FILE_SIZE) {
        return ack({
          success: false,
          message: `File content exceeds maximum allowed size of ${MAX_FILE_SIZE} characters`,
        });
      }

      // 4. Prepare broadcast payload with token-verified sender identity
      const updatePayload = {
        workspaceId,
        fileId: fileCheck.file._id.toString(),
        content,
        userId: user._id.toString(),
        userName: user.name,
        updatedAt: new Date().toISOString(),
      };

      // 5. Broadcast to other members in the workspace room (excluding the sender socket)
      socket.to(access.roomName).emit('file:code-update', updatePayload);

      return ack({
        success: true,
        fileId: fileCheck.file._id.toString(),
      });
    } catch (error) {
      console.error(`[Workspace Socket] Error syncing code change: ${error.message}`);
      return ack({ success: false, message: 'Internal server error syncing code change' });
    }
  });

  /**
   * 9. chat:send (Phase 8)
   * Payload: { workspaceId: string, content: string }
   * Callback: ack({ success: boolean, message?: object, error?: string })
   */
  socket.on('chat:send', async (payload, callback) => {
    const ack = typeof callback === 'function' ? callback : () => {};

    try {
      const { workspaceId, content } = payload || {};
      const access = await validateWorkspaceAccess(workspaceId);
      if (!access.valid) return ack({ success: false, message: access.message });

      if (typeof content !== 'string' || !content.trim()) {
        return ack({ success: false, message: 'Message content cannot be empty' });
      }

      const trimmedContent = content.trim();
      if (trimmedContent.length > 2000) {
        return ack({ success: false, message: 'Message content cannot exceed 2000 characters' });
      }

      // Verify user is still an authorized member of the workspace
      const membership = await WorkspaceMember.findOne({
        workspaceId,
        userId: user._id,
      });

      if (!membership) {
        return ack({ success: false, message: 'You are not a member of this workspace' });
      }

      // 1. Authoritative persistence in MongoDB first
      const savedMessage = await Message.create({
        workspaceId,
        senderId: user._id,
        content: trimmedContent,
      });

      // Clear chat typing state for this user upon message delivery
      presenceService.stopChatTyping(workspaceId, user._id);
      socket.to(access.roomName).emit('chat:typing', {
        workspaceId,
        userId: user._id,
        userName: user.name,
        isTyping: false,
      });

      // 2. Prepare persisted message payload for broadcast
      const messagePayload = {
        _id: savedMessage._id.toString(),
        workspaceId: savedMessage.workspaceId.toString(),
        content: savedMessage.content,
        sender: {
          _id: user._id.toString(),
          name: user.name,
          email: user.email,
        },
        createdAt: savedMessage.createdAt.toISOString(),
      };

      // 3. Broadcast to all sockets in the workspace room (client deduplicates by _id)
      io.to(access.roomName).emit('chat:message', messagePayload);

      return ack({
        success: true,
        message: messagePayload,
      });
    } catch (error) {
      console.error(`[Workspace Socket] Error sending chat message: ${error.message}`);
      return ack({ success: false, message: 'Internal server error sending message' });
    }
  });

  /**
   * 10. chat:typing:start (Phase 8)
   * Payload: { workspaceId: string }
   */
  socket.on('chat:typing:start', async (payload, callback) => {
    const ack = typeof callback === 'function' ? callback : () => {};

    try {
      const { workspaceId } = payload || {};
      const access = await validateWorkspaceAccess(workspaceId);
      if (!access.valid) return ack({ success: false, message: access.message });

      presenceService.startChatTyping(workspaceId, user._id, socket.id, user.name, () => {
        // Expiry safeguard: broadcast typing stop if client fails to emit stop
        io.to(access.roomName).emit('chat:typing', {
          workspaceId,
          userId: user._id,
          userName: user.name,
          isTyping: false,
        });
      });

      socket.to(access.roomName).emit('chat:typing', {
        workspaceId,
        userId: user._id,
        userName: user.name,
        isTyping: true,
      });

      return ack({ success: true });
    } catch (error) {
      console.error(`[Workspace Socket] Error starting chat typing: ${error.message}`);
      return ack({ success: false, message: 'Internal server error starting chat typing' });
    }
  });

  /**
   * 11. chat:typing:stop (Phase 8)
   * Payload: { workspaceId: string }
   */
  socket.on('chat:typing:stop', async (payload, callback) => {
    const ack = typeof callback === 'function' ? callback : () => {};

    try {
      const { workspaceId } = payload || {};
      const access = await validateWorkspaceAccess(workspaceId);
      if (!access.valid) return ack({ success: false, message: access.message });

      presenceService.stopChatTyping(workspaceId, user._id);

      socket.to(access.roomName).emit('chat:typing', {
        workspaceId,
        userId: user._id,
        userName: user.name,
        isTyping: false,
      });

      return ack({ success: true });
    } catch (error) {
      console.error(`[Workspace Socket] Error stopping chat typing: ${error.message}`);
      return ack({ success: false, message: 'Internal server error stopping chat typing' });
    }
  });

  // Track disconnection lifecycle and cleanup
  socket.on('disconnecting', (reason) => {
    const rooms = Array.from(socket.rooms).filter((r) => r !== socket.id);
    console.log(`[Workspace Socket] User ${user?._id} disconnecting from rooms [${rooms.join(', ')}] (Reason: ${reason})`);
  });

  socket.on('disconnect', (reason) => {
    console.log(`[Workspace Socket] User ${user?._id} disconnected [Socket: ${socket.id}] (Reason: ${reason})`);

    if (user && user._id) {
      const results = presenceService.handleDisconnect(socket.id, user._id);

      for (const res of results) {
        const roomName = `workspace:${res.workspaceId}`;

        if (res.clearedTyping) {
          io.to(roomName).emit('presence:typing', {
            workspaceId: res.workspaceId,
            userId: user._id,
            userName: user.name,
            fileId: res.lastFileId,
            isTyping: false,
          });
        }

        if (res.clearedActiveFile) {
          io.to(roomName).emit('presence:active-file', {
            workspaceId: res.workspaceId,
            userId: user._id,
            userName: user.name,
            fileId: null,
            fileName: null,
            status: 'IDLE',
          });
        }

        if (res.isLastSocket) {
          io.to(roomName).emit('presence:user-offline', {
            workspaceId: res.workspaceId,
            userId: user._id,
          });
        }
      }

      // Phase 8: Clean up chat typing for this disconnecting socket
      const chatCleared = presenceService.clearChatTypingForSocket(socket.id, user._id);
      for (const chatRes of chatCleared) {
        io.to(`workspace:${chatRes.workspaceId}`).emit('chat:typing', {
          workspaceId: chatRes.workspaceId,
          userId: user._id,
          userName: user.name,
          isTyping: false,
        });
      }
    }
  });
};

module.exports = { registerWorkspaceHandlers };
