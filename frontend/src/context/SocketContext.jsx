import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import { AuthContext } from './AuthContext';
import { createSocket, disconnectSocket, getSocket } from '../services/socket';

export const SocketContext = createContext(null);

export const SocketProvider = ({ children }) => {
  const { user, loading: authLoading } = useContext(AuthContext);

  const [socketInstance, setSocketInstance] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState('disconnected'); // 'disconnected' | 'connecting' | 'connected' | 'error'
  const [connectionError, setConnectionError] = useState(null);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState(null);

  // Phase 7: Online Presence & Typing State
  // Map of userId -> { userId, name, email, isOnline, activeFile: { fileId, fileName, status }, isTyping, typingFileId, fileName }
  const [presenceUsers, setPresenceUsers] = useState({});

  // Track the active workspace ID to automatically rejoin upon network reconnection
  const activeWorkspaceIdRef = useRef(null);

  const setActiveWorkspace = (id) => {
    activeWorkspaceIdRef.current = id;
    setActiveWorkspaceId(id);
  };

  useEffect(() => {
    // 1. Wait until authentication initialization finishes
    if (authLoading) return;

    // 2. If user is logged out or token is missing, disconnect and reset
    const token = localStorage.getItem('token');
    if (!user || !token) {
      disconnectSocket();
      setSocketInstance(null);
      setIsConnected(false);
      setConnectionStatus('disconnected');
      setConnectionError(null);
      activeWorkspaceIdRef.current = null;
      setActiveWorkspaceId(null);
      setPresenceUsers({});
      return;
    }

    // 3. Initialize or reuse socket instance
    const socket = createSocket(token);
    setSocketInstance(socket);

    const onConnect = () => {
      console.log(`[Socket] Connected to server (Socket ID: ${socket.id})`);
      setIsConnected(true);
      setConnectionStatus('connected');
      setConnectionError(null);

      // Reconnection support: Rejoin active workspace room automatically
      if (activeWorkspaceIdRef.current) {
        console.log(`[Socket] Reconnected - Rejoining active workspace room: ${activeWorkspaceIdRef.current}`);
        socket.emit('workspace:join', { workspaceId: activeWorkspaceIdRef.current }, (response) => {
          if (response?.success) {
            console.log(`[Socket] Successfully rejoined workspace room on reconnect: ${activeWorkspaceIdRef.current}`);
          } else {
            console.warn(`[Socket] Failed to rejoin workspace room on reconnect:`, response?.message);
          }
        });
      }
    };

    const onDisconnect = (reason) => {
      console.log(`[Socket] Disconnected from server (Reason: ${reason})`);
      setIsConnected(false);
      setConnectionStatus('disconnected');
      setPresenceUsers({});

      // If the server explicitly disconnected the socket (e.g., auth failure), manual reconnect is required
      if (reason === 'io server disconnect') {
        socket.connect();
      }
    };

    const onConnectError = (error) => {
      console.error(`[Socket] Connection error: ${error.message}`);
      setIsConnected(false);
      setConnectionStatus('error');
      setConnectionError(error.message || 'Connection error');
    };

    // --- Phase 7 Presence Event Handlers ---

    // 1. Snapshot on workspace join
    const onPresenceState = (payload) => {
      if (!payload || payload.workspaceId !== activeWorkspaceIdRef.current) return;
      const userMap = {};
      (payload.users || []).forEach((u) => {
        userMap[u.userId] = {
          userId: u.userId,
          name: u.name,
          email: u.email,
          isOnline: true,
          activeFile: u.activeFile || null,
          isTyping: !!u.isTyping,
          typingFileId: u.typingFileId || null,
        };
      });
      setPresenceUsers(userMap);
    };

    // 2. User came online
    const onUserOnline = (payload) => {
      if (!payload || payload.workspaceId !== activeWorkspaceIdRef.current) return;
      const { user: onlineUser } = payload;
      setPresenceUsers((prev) => ({
        ...prev,
        [onlineUser.userId]: {
          ...(prev[onlineUser.userId] || {}),
          userId: onlineUser.userId,
          name: onlineUser.name,
          email: onlineUser.email,
          isOnline: true,
        },
      }));
    };

    // 3. User went offline
    const onUserOffline = (payload) => {
      if (!payload || payload.workspaceId !== activeWorkspaceIdRef.current) return;
      const { userId } = payload;
      setPresenceUsers((prev) => {
        if (!prev[userId]) return prev;
        return {
          ...prev,
          [userId]: {
            ...prev[userId],
            isOnline: false,
            activeFile: null,
            isTyping: false,
            typingFileId: null,
          },
        };
      });
    };

    // 4. User active file changed
    const onActiveFile = (payload) => {
      if (!payload || payload.workspaceId !== activeWorkspaceIdRef.current) return;
      const { userId, userName, fileId, fileName, status } = payload;
      setPresenceUsers((prev) => ({
        ...prev,
        [userId]: {
          ...(prev[userId] || { userId, name: userName, email: '' }),
          isOnline: true,
          activeFile: fileId
            ? { fileId, fileName, status: status || 'VIEWING' }
            : null,
          // If deactivated file, clear typing
          isTyping: fileId ? prev[userId]?.isTyping : false,
        },
      }));
    };

    // 5. User typing status changed
    const onTyping = (payload) => {
      if (!payload || payload.workspaceId !== activeWorkspaceIdRef.current) return;
      const { userId, userName, fileId, fileName, isTyping } = payload;
      setPresenceUsers((prev) => ({
        ...prev,
        [userId]: {
          ...(prev[userId] || { userId, name: userName, email: '' }),
          isOnline: true,
          isTyping: !!isTyping,
          typingFileId: isTyping ? fileId : null,
          typingFileName: isTyping ? fileName : null,
        },
      }));
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on('presence:state', onPresenceState);
    socket.on('presence:user-online', onUserOnline);
    socket.on('presence:user-offline', onUserOffline);
    socket.on('presence:active-file', onActiveFile);
    socket.on('presence:typing', onTyping);

    // 4. Connect if not currently connected
    if (!socket.connected) {
      setConnectionStatus('connecting');
      socket.connect();
    } else {
      setIsConnected(true);
      setConnectionStatus('connected');
    }

    // 5. Cleanup listeners on unmount or user change
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.off('presence:state', onPresenceState);
      socket.off('presence:user-online', onUserOnline);
      socket.off('presence:user-offline', onUserOffline);
      socket.off('presence:active-file', onActiveFile);
      socket.off('presence:typing', onTyping);
    };
  }, [user, authLoading]);

  /**
   * Join a workspace room via Socket.IO.
   */
  const joinWorkspace = useCallback(async (workspaceId) => {
    return new Promise((resolve) => {
      const socket = getSocket();
      setActiveWorkspace(workspaceId);
      setPresenceUsers({});

      if (!socket || !socket.connected) {
        return resolve({
          success: false,
          message: 'Socket not connected yet. Will join upon connection.',
          pending: true,
        });
      }

      socket.emit('workspace:join', { workspaceId }, (response) => {
        if (response?.success) {
          console.log(`[Socket] Joined workspace room ${workspaceId}`);
        } else {
          console.warn(`[Socket] Failed to join workspace room: ${response?.message}`);
        }
        resolve(response);
      });
    });
  }, []);

  /**
   * Leave a workspace room via Socket.IO.
   */
  const leaveWorkspace = useCallback(async (workspaceId) => {
    return new Promise((resolve) => {
      const socket = getSocket();
      if (activeWorkspaceIdRef.current === workspaceId) {
        setActiveWorkspace(null);
        setPresenceUsers({});
      }

      if (!socket || !socket.connected) {
        return resolve({ success: true, message: 'Socket was not connected' });
      }

      socket.emit('workspace:leave', { workspaceId }, (response) => {
        console.log(`[Socket] Left workspace room ${workspaceId}`);
        resolve(response);
      });
    });
  }, []);

  /**
   * Emit file:active when user selects a file.
   */
  const emitFileActive = useCallback((workspaceId, fileId) => {
    const socket = getSocket();
    if (socket && socket.connected) {
      socket.emit('file:active', { workspaceId, fileId });
    }
  }, []);

  /**
   * Emit file:inactive when user deselects or closes a file.
   */
  const emitFileInactive = useCallback((workspaceId) => {
    const socket = getSocket();
    if (socket && socket.connected) {
      socket.emit('file:inactive', { workspaceId });
    }
  }, []);

  /**
   * Emit editor:focus when user focuses inside Monaco Editor.
   */
  const emitEditorFocus = useCallback((workspaceId, fileId) => {
    const socket = getSocket();
    if (socket && socket.connected) {
      socket.emit('editor:focus', { workspaceId, fileId });
    }
  }, []);

  /**
   * Emit editor:blur when user blurs Monaco Editor.
   */
  const emitEditorBlur = useCallback((workspaceId, fileId) => {
    const socket = getSocket();
    if (socket && socket.connected) {
      socket.emit('editor:blur', { workspaceId, fileId });
    }
  }, []);

  /**
   * Emit editor:typing:start when user starts typing code.
   */
  const emitTypingStart = useCallback((workspaceId, fileId) => {
    const socket = getSocket();
    if (socket && socket.connected) {
      socket.emit('editor:typing:start', { workspaceId, fileId });
    }
  }, []);

  /**
   * Emit editor:typing:stop when user stops typing code.
   */
  const emitTypingStop = useCallback((workspaceId, fileId) => {
    const socket = getSocket();
    if (socket && socket.connected) {
      socket.emit('editor:typing:stop', { workspaceId, fileId });
    }
  }, []);

  /**
   * Phase 8 Chat: Send a chat message with server acknowledgement.
   * Resolves with { success: boolean, message?: object, error?: string }
   */
  const emitChatSend = useCallback((workspaceId, content) => {
    return new Promise((resolve) => {
      const socket = getSocket();
      if (!socket || !socket.connected) {
        return resolve({ success: false, message: 'Socket is not connected' });
      }

      socket.emit('chat:send', { workspaceId, content }, (response) => {
        resolve(response || { success: false, message: 'No response from server' });
      });
    });
  }, []);

  /**
   * Phase 8 Chat: Emit chat:typing:start when user begins typing in chat.
   */
  const emitChatTypingStart = useCallback((workspaceId) => {
    const socket = getSocket();
    if (socket && socket.connected) {
      socket.emit('chat:typing:start', { workspaceId });
    }
  }, []);

  /**
   * Phase 8 Chat: Emit chat:typing:stop when user stops typing or clears input.
   */
  const emitChatTypingStop = useCallback((workspaceId) => {
    const socket = getSocket();
    if (socket && socket.connected) {
      socket.emit('chat:typing:stop', { workspaceId });
    }
  }, []);

  /**
   * Phase 9: Emit file:code-change for real-time code synchronization.
   * Resolves with { success: boolean, fileId?: string, message?: string }
   */
  const emitCodeChange = useCallback((workspaceId, fileId, content) => {
    return new Promise((resolve) => {
      const socket = getSocket();
      if (!socket || !socket.connected) {
        return resolve({ success: false, message: 'Socket is not connected' });
      }

      socket.emit('file:code-change', { workspaceId, fileId, content }, (response) => {
        resolve(response || { success: false, message: 'No response from server' });
      });
    });
  }, []);

  const value = {
    socket: socketInstance,
    isConnected,
    connectionStatus,
    connectionError,
    activeWorkspaceId,
    presenceUsers,
    joinWorkspace,
    leaveWorkspace,
    emitFileActive,
    emitFileInactive,
    emitEditorFocus,
    emitEditorBlur,
    emitTypingStart,
    emitTypingStop,
    emitChatSend,
    emitChatTypingStart,
    emitChatTypingStop,
    emitCodeChange,
  };

  return (
    <SocketContext.Provider value={value}>
      {children}
    </SocketContext.Provider>
  );
};

export const useSocket = () => {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error('useSocket must be used within a SocketProvider');
  }
  return context;
};
