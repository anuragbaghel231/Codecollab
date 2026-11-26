const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: [true, 'Workspace ID is required'],
      index: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Sender ID is required'],
      index: true,
    },
    content: {
      type: String,
      required: [true, 'Message content is required'],
      trim: true,
      minlength: [1, 'Message cannot be empty'],
      maxlength: [2000, 'Message cannot exceed 2000 characters'],
      validate: {
        validator: function (v) {
          return typeof v === 'string' && v.trim().length > 0 && v.trim().length <= 2000;
        },
        message: 'Message cannot be empty or exceed 2000 characters',
      },
    },
  },
  {
    timestamps: true,
  }
);

// Compound index for chronological message retrieval by workspace
messageSchema.index({ workspaceId: 1, createdAt: 1 });
messageSchema.index({ workspaceId: 1, _id: -1 });

module.exports = mongoose.model('Message', messageSchema);
