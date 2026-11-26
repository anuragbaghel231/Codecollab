const dns = require('node:dns');
try {
  dns.setServers(['8.8.8.8']);
} catch (e) {}

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGO_URI, {
      serverSelectionTimeoutMS: 10000,
    });
    console.log(`[Database] MongoDB Connected: host="${conn.connection.host}", database="${conn.connection.name}"`);
    return conn;
  } catch (error) {
    console.error(`[Database] MongoDB Atlas Connection Error: ${error.message}`);
    process.exit(1);
  }
};

module.exports = connectDB;
