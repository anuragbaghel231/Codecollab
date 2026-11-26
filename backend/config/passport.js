const passport = require('passport');
const LocalStrategy = require('passport-local').Strategy;
const JwtStrategy = require('passport-jwt').Strategy;
const ExtractJwt = require('passport-jwt').ExtractJwt;
const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const User = require('../models/User');
// secretOrKey: process.env.JWT_SECRET

// Local Strategy for email/password login
passport.use(
  new LocalStrategy(
    {
      usernameField: 'email',
      passwordField: 'password',
    },
    async (email, password, done) => {
      try {
        const dbHost = mongoose.connection.host || 'not connected';
        const dbName = mongoose.connection.name || 'none';
        const normalizedEmail = (email || '').toLowerCase().trim();

        console.log(`[Auth Diagnostic] Login attempt for email: "${normalizedEmail}"`);
        console.log(`[Auth Diagnostic] Connected to MongoDB: host="${dbHost}", database="${dbName}"`);

        const user = await User.findOne({ email: normalizedEmail });
        
        if (!user) {
          console.log(`[Auth Diagnostic] Result: User not found in database "${dbName}" for email "${normalizedEmail}"`);
          return done(null, false, { message: 'Invalid email or password' });
        }

        console.log(`[Auth Diagnostic] Result: User document found (_id: ${user._id}, name: "${user.name}"). Checking password match...`);

        const isMatch = await bcrypt.compare(password, user.passwordHash);
        console.log(`[Auth Diagnostic] bcrypt.compare() result: isMatch=${isMatch}`);
        
        if (!isMatch) {
          console.log(`[Auth Diagnostic] Result: Password comparison failed for user ${user._id}`);
          return done(null, false, { message: 'Invalid email or password' });
        }

        console.log(`[Auth Diagnostic] Result: Password match successful for user ${user._id}`);
        return done(null, user);
      } catch (error) {
        console.error(`[Auth Diagnostic] Error during authentication: ${error.message}`);
        return done(error);
      }
    }
  )
);

// JWT Strategy for protected routes
const jwtOptions = {
  jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
  secretOrKey: process.env.JWT_SECRET,
};

passport.use(
  new JwtStrategy(jwtOptions, async (jwtPayload, done) => {
    try {
      const user = await User.findById(jwtPayload.id);
      
      if (!user) {
        return done(null, false);
      }
      
      return done(null, user);
    } catch (error) {
      return done(error, false);
    }
  })
);
