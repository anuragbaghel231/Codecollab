const express = require('express');
const passport = require('passport');
const { register, login, logout, me } = require('../controllers/authController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.post('/register', register);

// Passport local middleware for login route
router.post('/login', (req, res, next) => {
  passport.authenticate('local', { session: false }, (err, user, info) => {
    if (err) return next(err);
    if (!user) {
      return res.status(401).json({ success: false, message: info?.message || 'Invalid email or password' });
    }
    req.user = user;
    next();
  })(req, res, next);
}, login);

router.post('/logout', logout);

router.get('/me', requireAuth, me);

module.exports = router;
