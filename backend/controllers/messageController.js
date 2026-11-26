const mongoose = require('mongoose');
const Message = require('../models/Message');

/**
 * @desc    Get chat message history for a workspace
 * @route   GET /api/workspaces/:id/messages
 * @access  Private (Workspace members only)
 */
const getWorkspaceMessages = async (req, res) => {
  try {
    const workspaceId = req.params.id;

    // Optional query parameters: limit (default 50, max 100), before (cursor timestamp)
    let limit = parseInt(req.query.limit, 10);
    if (isNaN(limit) || limit <= 0) {
      limit = 50;
    } else if (limit > 100) {
      limit = 100;
    }

    const query = { workspaceId };

    if (req.query.before) {
      const beforeDate = new Date(req.query.before);
      if (!isNaN(beforeDate.getTime())) {
        query.createdAt = { $lt: beforeDate };
      }
    }

    // Query the latest messages matching criteria
    const rawMessages = await Message.find(query)
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate('senderId', '_id name email');

    // Reverse to chronological order (oldest to newest) for chat stream rendering
    const formattedMessages = rawMessages.reverse().map((m) => ({
      _id: m._id,
      workspaceId: m.workspaceId,
      content: m.content,
      sender: {
        _id: m.senderId?._id || m.senderId,
        name: m.senderId?.name || 'Unknown',
        email: m.senderId?.email || '',
      },
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    }));

    return res.json({
      success: true,
      count: formattedMessages.length,
      messages: formattedMessages,
    });
  } catch (error) {
    console.error('Error fetching workspace messages:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error fetching chat history',
    });
  }
};

module.exports = {
  getWorkspaceMessages,
};
