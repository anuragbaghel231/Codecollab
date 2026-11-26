const { Server } = require('socket.io');
const socketAuth = require('./socketAuth');
const { registerWorkspaceHandlers } = require('./workspaceSocket');

let io = null;

/**
 * Initialize Socket.IO with the shared HTTP server.
 *
 * @param {import('http').Server} httpServer
 * @returns {import('socket.io').Server}
 */
const initSocket = (httpServer) => {
  const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';

  io = new Server(httpServer, {
    cors: {
      origin: clientUrl,
      methods: ['GET', 'POST'],
      credentials: true,
    },
    // Keep default transports (polling upgrading to websocket) for reliability and firewall traversal
    transports: ['polling', 'websocket'],
  });

  // Register JWT authentication middleware
  io.use(socketAuth);

  // Connection handler
  io.on('connection', (socket) => {
    console.log(`[Socket] Client connected: ${socket.id} (User: ${socket.data.user?._id})`);

    // Register workspace-specific handlers (join/leave/rooms)
    registerWorkspaceHandlers(io, socket);

    // Global socket error handler
    socket.on('error', (err) => {
      console.error(`[Socket] Error on socket ${socket.id}: ${err.message}`);
    });
  });

  console.log(`[Socket] Socket.IO server initialized with allowed origin: ${clientUrl}`);
  return io;
};

/**
 * Access the initialized Socket.IO instance.
 * @returns {import('socket.io').Server}
 */
const getIO = () => {
  if (!io) {
    throw new Error('Socket.IO has not been initialized. Call initSocket(server) first.');
  }
  return io;
};

module.exports = {
  initSocket,
  getIO,
};

