const jwt = require('jsonwebtoken');
const User = require('../models/User');

/**
 * Socket.IO connection authentication middleware.
 * Verifies the JWT passed in the handshake auth payload,
 * validates against MongoDB, and attaches safe user data to socket.data.user.
 */
const socketAuth = async (socket, next) => {
  try {
    // 1. Extract token from handshake auth or headers (fallback)
    const rawToken = socket.handshake.auth?.token || socket.handshake.headers?.authorization;

    if (!rawToken || typeof rawToken !== 'string') {
      console.warn(`[Socket Auth] Rejected connection: Missing token [Socket: ${socket.id}]`);
      return next(new Error('Authentication error: Token not provided'));
    }

    // Strip "Bearer " prefix if client supplied it
    const token = rawToken.startsWith('Bearer ') ? rawToken.slice(7).trim() : rawToken.trim();

    if (!token) {
      console.warn(`[Socket Auth] Rejected connection: Empty token [Socket: ${socket.id}]`);
      return next(new Error('Authentication error: Token not provided'));
    }

    // 2. Verify JWT signature & expiration using the shared JWT_SECRET
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        console.warn(`[Socket Auth] Rejected connection: Token expired [Socket: ${socket.id}]`);
        return next(new Error('Authentication error: Token expired'));
      }
      console.warn(`[Socket Auth] Rejected connection: Invalid token signature [Socket: ${socket.id}]`);
      return next(new Error('Authentication error: Invalid token'));
    }

    // 3. Verify payload format (matching authController login: { id: user._id })
    if (!decoded || !decoded.id) {
      console.warn(`[Socket Auth] Rejected connection: Token payload missing user ID [Socket: ${socket.id}]`);
      return next(new Error('Authentication error: Invalid token payload'));
    }

    // 4. Retrieve user from MongoDB to ensure user still exists in system
    const user = await User.findById(decoded.id).select('_id name email createdAt');
    if (!user) {
      console.warn(`[Socket Auth] Rejected connection: User not found for ID ${decoded.id} [Socket: ${socket.id}]`);
      return next(new Error('Authentication error: User not found'));
    }

    // 5. Attach safe user information to socket.data (no password hashes, no sensitive internals)
    socket.data.user = {
      _id: user._id.toString(),
      name: user.name,
      email: user.email,
    };

    console.log(`[Socket Auth] Authenticated connection for user ${user._id} (${user.email}) [Socket: ${socket.id}]`);
    return next();
  } catch (error) {
    console.error(`[Socket Auth] Unexpected error during socket authentication: ${error.message}`);
    return next(new Error('Authentication error: Internal server error'));
  }
};

module.exports = socketAuth;

