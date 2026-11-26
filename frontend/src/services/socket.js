import { io } from 'socket.io-client';

let socket = null;

/**
 * Derives the Socket.IO server URL from the configured API URL.
 * Removes trailing '/api' so it points directly to the HTTP server root.
 */
export const getSocketUrl = () => {
  const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
  return apiUrl.replace(/\/api\/?$/, '');
};

/**
 * Initializes or reuses the singleton Socket.IO client instance.
 * Sends the JWT strictly via the handshake auth option (never query params).
 *
 * @param {string} token - The user's JWT authentication token
 * @returns {import('socket.io-client').Socket}
 */
export const createSocket = (token) => {
  // If an existing socket exists and is already connected with this token, return it
  if (socket && socket.connected && socket.auth?.token === token) {
    return socket;
  }

  // Disconnect any existing instance before creating a new connection
  if (socket) {
    socket.disconnect();
    socket.removeAllListeners();
    socket = null;
  }

  const socketUrl = getSocketUrl();

  socket = io(socketUrl, {
    auth: (cb) => {
      // Always supply the latest JWT from localStorage or initial token
      const currentToken = localStorage.getItem('token') || token;
      cb({ token: currentToken });
    },
    autoConnect: false, // Explicit connection managed by SocketContext
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    timeout: 10000,
    transports: ['polling', 'websocket'],
  });

  return socket;
};

/**
 * Returns the active socket instance, or null if not created.
 */
export const getSocket = () => socket;

/**
 * Disconnects the socket and cleans up instance references.
 */
export const disconnectSocket = () => {
  if (socket) {
    socket.disconnect();
    socket.removeAllListeners();
    socket = null;
  }
};

