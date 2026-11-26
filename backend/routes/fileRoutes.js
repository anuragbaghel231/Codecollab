const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const { validateObjectId } = require('../middleware/workspaceAuth');
const {
  getFileById,
  updateFile,
  deleteFile,
} = require('../controllers/fileController');

const router = express.Router();

// File-specific routes
router.get(
  '/:fileId',
  requireAuth,
  validateObjectId('fileId'),
  getFileById
);

router.put(
  '/:fileId',
  requireAuth,
  validateObjectId('fileId'),
  updateFile
);

router.delete(
  '/:fileId',
  requireAuth,
  validateObjectId('fileId'),
  deleteFile
);

module.exports = router;
