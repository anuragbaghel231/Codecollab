const mongoose = require('mongoose');

const fileSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: [true, 'Workspace ID is required'],
      index: true,
    },
    parentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'File',
      default: null,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'File or folder name is required'],
      trim: true,
      minlength: [1, 'Name cannot be empty'],
      maxlength: [255, 'Name cannot exceed 255 characters'],
      validate: {
        validator: function (v) {
          // Reject path separators and invalid directory traversal names
          if (!v || v.trim().length === 0) return false;
          if (v.includes('/') || v.includes('\\')) return false;
          if (v === '.' || v === '..') return false;
          return true;
        },
        message: 'Name cannot contain path separators ("/" or "\\") or invalid characters',
      },
    },
    type: {
      type: String,
      enum: {
        values: ['FILE', 'FOLDER'],
        message: '{VALUE} is not a valid file type. Must be FILE or FOLDER',
      },
      required: [true, 'Type is required'],
    },
    content: {
      type: String,
      default: function () {
        return this.type === 'FILE' ? '' : undefined;
      },
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Created by user ID is required'],
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Updated by user ID is required'],
    },
  },
  {
    timestamps: true,
  }
);

// Compound unique index ensuring no sibling duplicate names under the same parent in a workspace
fileSchema.index({ workspaceId: 1, parentId: 1, name: 1 }, { unique: true });

// Pre-save hook to ensure folders do not store content
fileSchema.pre('save', function () {
  if (this.type === 'FOLDER') {
    this.content = undefined;
  }
});

module.exports = mongoose.model('File', fileSchema);
