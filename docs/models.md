# CodeCollab Mongoose Data Models Reference

CodeCollab utilizes Mongoose (ODM) with MongoDB Atlas or local MongoDB instances. The database schema enforces relational constraints, unique indexes, timestamps, and cascade deletion rules.

---

## 1. User Model (`backend/models/User.js`)

Represents registered platform developers.

### Schema Fields
| Field | Type | Modifiers / Constraints | Description |
|---|---|---|---|
| `name` | `String` | Required, trimmed, max 100 chars | Full name of the developer |
| `email` | `String` | Required, unique, lowercase, trimmed | Normalized login email address |
| `passwordHash` | `String` | Required, `select: false` | Bcrypt password hash (salt rounds: 10) |
| `createdAt` | `Date` | Managed by `{ timestamps: true }` | Account creation timestamp |
| `updatedAt` | `Date` | Managed by `{ timestamps: true }` | Last profile update timestamp |

### Indexes & Security
- Unique index on `email`: `{ email: 1 }, { unique: true }`.
- `passwordHash` has `select: false` to ensure password hashes are never returned by default in queries or API responses.

---

## 2. Workspace Model (`backend/models/Workspace.js`)

Represents collaborative project containers.

### Schema Fields
| Field | Type | Modifiers / Constraints | Description |
|---|---|---|---|
| `name` | `String` | Required, trimmed, 2-50 chars | Name of the workspace project |
| `description` | `String` | Optional, trimmed, max 500 chars | Summary of workspace purpose |
| `owner` | `ObjectId` | Ref: `'User'`, required | Creator and primary administrator |
| `createdAt` | `Date` | Managed by `{ timestamps: true }` | Workspace creation timestamp |
| `updatedAt` | `Date` | Managed by `{ timestamps: true }` | Last modification timestamp |

### Relationships & Cascade Behavior
- When a workspace is deleted via `DELETE /api/workspaces/:id`, cascade cleanup removes:
  - All `WorkspaceMember` documents for the workspace.
  - All `File` documents (files and directories) in the workspace.
  - All `Invitation` records linked to the workspace.
  - All `Message` documents posted in the workspace chat.

---

## 3. WorkspaceMember Model (`backend/models/WorkspaceMember.js`)

Manages role-based access control (RBAC) linking Users to Workspaces.

### Schema Fields
| Field | Type | Modifiers / Constraints | Description |
|---|---|---|---|
| `workspaceId` | `ObjectId` | Ref: `'Workspace'`, required | Parent workspace reference |
| `userId` | `ObjectId` | Ref: `'User'`, required | Member user reference |
| `role` | `String` | Enum: `['OWNER', 'MEMBER']`, default: `'MEMBER'` | Authorization role level |
| `joinedAt` | `Date` | Default: `Date.now` | Timestamp member joined |

### Compound Indexes
- `{ workspaceId: 1, userId: 1 }, { unique: true }`: Enforces that a user cannot have duplicate membership records within the same workspace.
- `{ userId: 1 }`: Optimized index for fetching all workspaces an authenticated user participates in.

---

## 4. File Model (`backend/models/File.js`)

Represents the hierarchical virtual file system.

### Schema Fields
| Field | Type | Modifiers / Constraints | Description |
|---|---|---|---|
| `workspaceId` | `ObjectId` | Ref: `'Workspace'`, required | Parent workspace reference |
| `name` | `String` | Required, trimmed, max 255 chars | File or directory name |
| `type` | `String` | Enum: `['FILE', 'FOLDER']`, required | Node type discriminator |
| `parentId` | `ObjectId` | Ref: `'File'`, default: `null` | Parent directory reference (`null` = root) |
| `content` | `String` | Default: `''` | Text/code contents (for `type: 'FILE'`) |
| `createdAt` | `Date` | Managed by `{ timestamps: true }` | File creation timestamp |
| `updatedAt` | `Date` | Managed by `{ timestamps: true }` | Last saved modification timestamp |

### Compound Indexes & Constraints
- `{ workspaceId: 1, parentId: 1, name: 1 }, { unique: true }`: Enforces unique sibling names within the same folder or at root level.
- `{ workspaceId: 1 }`: Quick retrieval of full workspace file tree.

### Recursive Deletion
When a `FOLDER` is deleted, all descendant files and subfolders are identified recursively via their `parentId` chains and removed in a single atomic batch.

---

## 5. Invitation Model (`backend/models/Invitation.js`)

Handles asynchronous collaborator invitations.

### Schema Fields
| Field | Type | Modifiers / Constraints | Description |
|---|---|---|---|
| `workspace` | `ObjectId` | Ref: `'Workspace'`, required | Target workspace |
| `inviter` | `ObjectId` | Ref: `'User'`, required | User who sent the invite (must be Owner) |
| `invitee` | `ObjectId` | Ref: `'User'`, required | Registered user recipient |
| `status` | `String` | Enum: `['PENDING', 'ACCEPTED', 'REJECTED']`, default: `'PENDING'` | Invitation state |
| `createdAt` | `Date` | Managed by `{ timestamps: true }` | Invitation timestamp |
| `updatedAt` | `Date` | Managed by `{ timestamps: true }` | Resolution timestamp |

### Unique Constraints
- Compound index `{ workspace: 1, invitee: 1, status: 1 }` prevents redundant pending invitations to the same user.

---

## 6. Message Model (`backend/models/Message.js`)

Persists real-time team communication.

### Schema Fields
| Field | Type | Modifiers / Constraints | Description |
|---|---|---|---|
| `workspaceId` | `ObjectId` | Ref: `'Workspace'`, required | Target workspace chat room |
| `sender` | `ObjectId` | Ref: `'User'`, required | Message author |
| `content` | `String` | Required, trimmed, 1-2000 chars | Message text content |
| `createdAt` | `Date` | Managed by `{ timestamps: true }` | Transmission timestamp |
| `updatedAt` | `Date` | Managed by `{ timestamps: true }` | Edit timestamp |

### Query Indexes
- Compound index `{ workspaceId: 1, createdAt: -1 }`: Enables fast pagination of recent chat history without full-table scans.
