const dns = require('node:dns');
dns.setServers(['8.8.8.8']);
require('dotenv').config();
const http = require('http');
const app = require('./app');
const connectDB = require('./config/db');
const { initSocket } = require('./socket');

// Connect to MongoDB
connectDB();

const server = http.createServer(app);

// Attach Socket.IO to the shared HTTP server
const io = initSocket(server);

const PORT = process.env.PORT || 5000;

server.on('error', (error) => {
  console.error(`[Server] Startup error: ${error.message}`);
});

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});

module.exports = { server, io };
