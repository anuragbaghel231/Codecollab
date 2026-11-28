# CodeCollab — Real-Time Collaborative Cloud IDE

CodeCollab is a full-stack, cloud-based collaborative development environment designed for distributed software engineering teams, pair programmers, technical interviewers, and educators. It pairs a high-performance Monaco Editor frontend with a robust Express/Socket.IO backend and MongoDB database, delivering sub-second real-time code synchronization, live presence indicators, an interactive virtual file tree, and team chat.

---

## Table of Contents
1. [Project Overview & Value Proposition](#1-project-overview--value-proposition)
2. [Problem Statement & Motivation](#2-problem-statement--motivation)
3. [Core Features](#3-core-features)
4. [Technology Stack](#4-technology-stack)
5. [System Architecture](#5-system-architecture)
6. [Folder Structure](#6-folder-structure)
7. [Installation Guide](#7-installation-guide)
8. [Environment Configuration](#8-environment-configuration)
9. [Running the Application](#9-running-the-application)
10. [MongoDB Configuration & Multi-Environment Setup](#10-mongodb-configuration--multi-environment-setup)
11. [Authentication Flow](#11-authentication-flow)
12. [Workspace & Membership Lifecycle](#12-workspace--membership-lifecycle)
13. [Real-Time Communication (Socket.IO)](#13-real-time-communication-socketio)
14. [Real-Time Code Synchronization (Phase 9)](#14-real-time-code-synchronization-phase-9)
15. [REST API Reference Overview](#15-rest-api-reference-overview)
16. [Testing Instructions](#16-testing-instructions)
17. [Security Measures & Auditing](#17-security-measures--auditing)
18. [Known Limitations](#18-known-limitations)
19. [Future Enhancements](#19-future-enhancements)

---

## 1. Project Overview & Value Proposition

In modern software development, remote and hybrid teams frequently struggle with clunky screen-sharing sessions, fragmented chat windows, and git merge conflicts when collaborating synchronously on code.

**CodeCollab bridges this gap by providing an in-browser cloud workspace where developers can:**
- Create and organize multi-file codebases in an intuitive hierarchical file explorer.
- Edit code simultaneously with team members in real time via Monaco Editor (the editor powering VS Code).
- View collaborator active focus, cursor presence, and live typing indicators.
- Communicate instantly in dedicated, persistent workspace chat channels.
- Enforce strict role-based access control (RBAC) ensuring code security across organizations.

---

## 2. Problem Statement & Motivation

Remote pair programming often relies on video conferencing software (Zoom, Google Meet) with desktop screen sharing. This paradigm suffers from severe limitations:
- **Passive Collaboration**: Only the screen sharer can type; other developers are forced into passive viewing.
- **High Bandwidth & Latency**: Video streaming consumes substantial network bandwidth and introduces noticeable compression artifacts and input lag.
- **Context Fragmentation**: Team chat, code review, and editor live in disparate windows.
- **Lack of Access Control**: Temporary collaborators often require full repository cloning or SSH access to private machines.

CodeCollab eliminates these frictions by turning any browser into a lightweight, authenticated, synchronized development cockpit.

---

## 3. Core Features

### 3.1 Authentication & User Management
- Secure user registration and login with Passport.js Local Strategy and JWT bearer tokens.
- Native `bcrypt` password hashing with salt rounds of 10 and hidden hash projections (`select: false`).
- Persistent login sessions with automatic token expiration and protected route guards.

### 3.2 Workspace & Membership Management
- Workspace creation with automated `OWNER` assignment.
- Role-based access control (`OWNER` vs `MEMBER`).
- Collaborative invitation system (send by email, accept, decline).
- Workspace listing with live search and filtering.
- Cascade deletion: Deleting a workspace cleans up all associated files, members, invites, and messages.

### 3.3 Virtual File System
- Hierarchical file tree supporting nested directories and files.
- File and folder creation, deletion, and renaming.
- Recursive deletion of folders and all child descendants.
- Sibling name collision prevention via compound MongoDB indexes.
- Unsaved changes modal preventing accidental data loss when switching files.

### 3.4 Monaco Editor Integration
- Embedded Microsoft Monaco Editor with default clean light theme (`vs`).
- Multi-language syntax highlighting (JavaScript, TypeScript, HTML, CSS, JSON, Markdown, Python, Java, and more).
- Fluid responsive layout with explicit `min-w-0 min-h-0` constraints and `automaticLayout: true`.
- Shortcut keybinding support (Ctrl+S / Cmd+S to save changes).
- Save status badge (`Saved`, `Unsaved changes`, `Saving...`, `Save failed`).

### 3.5 Real-Time Presence & Typing Indicators (Phase 7)
- Live member presence list with online/offline status dots.
- Active file indicators revealing which file each collaborator is viewing or editing.
- Debounced editor typing indicator (`"Alice is typing in index.js..."`).
- In-memory presence map synced via Socket.IO room events.

### 3.6 Real-Time Workspace Chat (Phase 8)
- Persistent workspace chat panel embedded alongside the code editor or in full view.
- Real-time message broadcasting to all authorized workspace members.
- Instant delivery acknowledgements and error notifications.
- Chat typing indicators (`"Bob is typing..."`).
- Message character limits (max 2000 chars) and sanitization.

### 3.7 Real-Time Code Synchronization (Phase 9)
- Sub-second code change propagation across all active workspace collaborators.
- Debounced client emissions (250ms) to conserve network bandwidth and eliminate race conditions.
- Strict multi-layer server validation (socket auth, workspace membership, file existence, and type check).
- Cursor and scroll preservation on remote change application.

---

## 4. Technology Stack

### Frontend
- **Framework**: React 18 (Vite build system)
- **Styling**: Tailwind CSS (v4) with custom responsive container rules
- **Code Editor**: `@monaco-editor/react` (Microsoft Monaco Editor v0.46+)
- **Routing**: `react-router-dom` (v6) with protected route wrappers
- **WebSocket Client**: `socket.io-client` (v4)
- **HTTP Client**: `axios` with global auth interceptors
- **Icons**: `react-icons` (Feather Icons pack)

### Backend
- **Runtime**: Node.js (v18+)
- **Server Framework**: Express.js (v4)
- **Real-Time Engine**: Socket.IO (v4) with JWT handshake middleware
- **Database ODM**: Mongoose (v8) with schema validation and indexing
- **Authentication**: Passport.js (Local Strategy) & `jsonwebtoken` (JWT)
- **Password Security**: Native `bcrypt`
- **Environment**: `dotenv` with safe fallbacks

### Database & Infrastructure
- **Database**: MongoDB Atlas (Cloud) / Local MongoDB Server (v6+)
- **Protocol**: HTTP/1.1 (REST) + WebSockets (WSS)

---

## 5. System Architecture

```
+--------------------------------------------------------------------------+
|                             Browser Client                               |
|  +---------------------+  +--------------------+  +-------------------+  |
|  |  React UI & State   |  |   Monaco Editor    |  |  Socket.IO Client |  |
|  |  (Contexts & Pages) |  | (vs light default) |  | (Reconnecting WS) |  |
|  +---------------------+  +--------------------+  +-------------------+  |
+--------------------------------------------------------------------------+
                     | HTTP REST (JWT)         | WebSocket Events
                     v                         v
+--------------------------------------------------------------------------+
|                       Node.js / Express Server                           |
|  +--------------------------------------------------------------------+  |
|  |                          REST API Router                           |  |
|  |  - /api/auth (Login, Register, Profile)                            |  |
|  |  - /api/workspaces (CRUD, Members, Settings)                       |  |
|  |  - /api/files (Virtual File System, Tree, CRUD)                    |  |
|  |  - /api/invitations (Send, Accept, Decline)                        |  |
|  |  - /api/workspaces/:id/messages (History, REST fallback)           |  |
|  +--------------------------------------------------------------------+  |
|  +--------------------------------------------------------------------+  |
|  |                     Socket.IO Event Handlers                       |  |
|  |  - Authentication Middleware (socketAuth.js)                       |  |
|  |  - Room Isolation Engine (`workspace:<workspaceId>`)              |  |
|  |  - Presence & Focus Tracker (file:active, editor:focus)            |  |
|  |  - Code Sync Engine (file:code-change -> file:code-update)         |  |
|  |  - Chat Pipeline (chat:send -> chat:message)                      |  |
|  +--------------------------------------------------------------------+  |
+--------------------------------------------------------------------------+
                                    |
                                    v
+--------------------------------------------------------------------------+
|                         MongoDB Atlas / Local DB                         |
|   Collections: Users | Workspaces | WorkspaceMembers | Files | Messages  |
+--------------------------------------------------------------------------+
```

For detailed architectural flow diagrams and socket life cycle specifications, see [docs/architecture.md](docs/architecture.md).

---

## 6. Folder Structure

```
Codecollab/
├── .gitignore                      # Root git ignore (protects .env and build assets)
├── README.md                       # Comprehensive project documentation
├── docs/                           # Technical documentation
│   ├── architecture.md             # System architecture & lifecycle
│   ├── api.md                      # REST API endpoint reference
│   ├── socket_events.md            # Socket.IO events & protocol reference
│   └── models.md                   # Mongoose schemas & data models
└── codecollab/                     # Application source tree
    ├── backend/                    # Express + Socket.IO Server
    │   ├── config/                 # Database & Passport configurations
    │   ├── controllers/            # REST route controllers
    │   ├── middleware/             # Auth & validation middleware
    │   ├── models/                 # Mongoose schema models
    │   ├── routes/                 # Express API routes
    │   ├── sockets/                # Socket.IO handlers & auth
    │   ├── test_phase10_comprehensive.js # Automated 105-test suite
    │   ├── .env.example            # Backend environment template
    │   ├── package.json            # Backend dependencies & test scripts
    │   └── server.js               # Application entry point
    └── frontend/                   # React + Vite Client
        ├── src/
        │   ├── components/         # Reusable UI components
        │   │   ├── Chat/           # ChatPanel component
        │   │   ├── Editor/         # CodeEditor, EditorPane, Toolbar, Modals
        │   │   ├── FileTree/       # FileExplorer, Tree Nodes, Modals
        │   │   ├── Members/        # PresenceList component
        │   │   ├── Navbar.jsx      # Sticky navigation with live socket status
        │   │   └── ProtectedRoute.jsx # Route authorization gate
        │   ├── context/            # AuthContext & SocketContext providers
        │   ├── pages/              # Login, Register, Dashboard, WorkspaceDetails
        │   ├── services/           # Axios API client & Socket.IO factories
        │   ├── utils/              # Language helpers & formatters
        │   ├── App.jsx             # Top-level routing & layout
        │   └── index.css           # Tailwind CSS directives & editor classes
        ├── test_responsive_layout.cjs # Responsive Monaco layout test script
        ├── .env.example            # Frontend environment template
        ├── package.json            # Frontend dependencies & scripts
        └── vite.config.js          # Vite configuration
```

---

## 7. Installation Guide

### Prerequisites
- **Node.js**: v18.0.0 or higher
- **npm**: v9.0.0 or higher
- **MongoDB**: Active MongoDB Atlas cluster or local MongoDB instance (v6.0+)
- **Git**

### Step-by-Step Setup
1. **Clone the repository:**
   ```bash
   git clone https://github.com/your-username/CodeCollab.git
   cd CodeCollab
   ```

2. **Install Backend Dependencies:**
   ```bash
   cd codecollab/backend
   npm install
   ```

3. **Install Frontend Dependencies:**
   ```bash
   cd ../frontend
   npm install
   ```

---

## 8. Environment Configuration

### Backend Configuration (`codecollab/backend/.env`)
Create a `.env` file inside `codecollab/backend/` using `codecollab/backend/.env.example` as a template:
```ini
PORT=5000
MONGO_URI=mongodb://localhost:27017/codecollab
JWT_SECRET=your_super_secret_jwt_key_here
JWT_EXPIRES_IN=1d
CLIENT_URL=http://localhost:5173
```
*Never commit real credentials or production connection strings to Git.*

### Frontend Configuration (`codecollab/frontend/.env`)
Create a `.env` file inside `codecollab/frontend/` using `codecollab/frontend/.env.example` as a template:
```ini
VITE_API_URL=http://localhost:5000/api
```

---

## 9. Running the Application

### Starting the Backend Server
From `codecollab/backend/`:
```bash
# Production mode
npm start

# Development mode (with live reload)
npm run dev
```
The server will start on port `5000` (e.g. `http://localhost:5000`).

### Starting the Frontend Development Server
From `codecollab/frontend/`:
```bash
npm run dev
```
Vite will start the client on `http://localhost:5173`. Open this URL in your web browser.

---

## 10. MongoDB Configuration & Multi-Environment Setup

CodeCollab supports both MongoDB Atlas (cloud) and local MongoDB installations.
- **Connection Configuration**: Managed in `backend/config/db.js`.
- **Database Name Verification**: The backend establishes a strict connection and verifies the database name and cluster host without exposing credentials in server logs.
- **Atlas URI Example**:
  `mongodb+srv://<username>:<password>@cluster0.mongodb.net/test?retryWrites=true&w=majority`
- **Local MongoDB URI Example**:
  `mongodb://127.0.0.1:27017/codecollab`

---

## 11. Authentication Flow

1. **User Registration**:
   - `POST /api/auth/register` creates user records. Password is encrypted using `bcrypt.hash(password, 10)`.
2. **User Login**:
   - `POST /api/auth/login` validates credentials with Passport Local Strategy.
   - Upon verification, an HMAC-SHA256 signed JWT is generated containing `{ _id, email, name }`.
3. **Session Persistence**:
   - Frontend stores the token in `localStorage`.
   - Subsequent Axios requests include `Authorization: Bearer <token>`.
4. **WebSocket Authentication**:
   - Socket connection passes the JWT in the handshake auth object (`auth: { token }`).
   - Sockets with expired or malformed tokens are immediately rejected.

---

## 12. Workspace & Membership Lifecycle

1. **Creation**:
   - Authenticated user calls `POST /api/workspaces`.
   - The server creates the Workspace document and automatically creates a `WorkspaceMember` record with `role: "OWNER"`.
2. **Invitation**:
   - Workspace owners can invite other registered users via `POST /api/workspaces/:id/invitations`.
   - Invitee receives the invite in their dashboard inbox (`GET /api/invitations`).
3. **Acceptance / Decline**:
   - Accepting (`POST /api/invitations/:id/accept`) creates a `WorkspaceMember` document with `role: "MEMBER"`.
   - Declining (`POST /api/invitations/:id/reject`) marks the invite as rejected.
4. **Access Control**:
   - Both `OWNER` and `MEMBER` roles can create, edit, rename, and delete files, and participate in chat and real-time code editing.
   - Only `OWNER` can edit workspace metadata, invite new members, remove members, or delete the workspace.

---

## 13. Real-Time Communication (Socket.IO)

All real-time communication occurs over Socket.IO rooms:
- **Room Naming**: `workspace:<workspaceId>`
- **Room Joining**: `socket.emit('workspace:join', { workspaceId }, ack)`
- **Room Leaving**: `socket.emit('workspace:leave', { workspaceId }, ack)`
- **Automatic Reconnection**: Upon network blips, the client automatically rejoins the active workspace room and synchronizes state.

---

## 14. Real-Time Code Synchronization (Phase 9)

1. **Input & Debounce**:
   - As a developer types in Monaco Editor, changes are tracked locally in state.
   - A 250ms debounce timer buffers keystrokes before emitting `file:code-change`.
2. **Server Verification**:
   - Server checks that socket is authenticated, user belongs to the workspace, file exists, and file is of type `FILE`.
3. **Broadcast**:
   - Server emits `file:code-update` to all other room members using `socket.to("workspace:" + workspaceId).emit`.
   - The initiating client is excluded from the broadcast, avoiding echo loops.
4. **Editor Application**:
   - Collaborators' editors receive `file:code-update` and update draft contents.
   - Monaco Editor cursor and scroll positions are saved and restored seamlessly.

---

## 15. REST API Reference Overview

| Endpoint | Method | Access | Description |
|---|---|---|---|
| `/api/auth/register` | `POST` | Public | Register a new user account |
| `/api/auth/login` | `POST` | Public | Authenticate user & return JWT |
| `/api/auth/me` | `GET` | Protected | Fetch current user profile |
| `/api/workspaces` | `GET` | Protected | List user's workspaces (Owner or Member) |
| `/api/workspaces` | `POST` | Protected | Create new workspace |
| `/api/workspaces/:id` | `GET` | Protected | Get workspace details |
| `/api/workspaces/:id` | `PUT` | Protected | Update workspace name/description (Owner) |
| `/api/workspaces/:id` | `DELETE` | Protected | Delete workspace & cascade delete assets |
| `/api/workspaces/:id/members` | `GET` | Protected | List workspace members |
| `/api/workspaces/:id/members/:userId` | `DELETE` | Protected | Remove workspace member (Owner) |
| `/api/workspaces/:id/invitations` | `POST` | Protected | Send workspace invitation (Owner) |
| `/api/invitations` | `GET` | Protected | List pending invitations for current user |
| `/api/invitations/:id/accept` | `POST` | Protected | Accept workspace invitation |
| `/api/invitations/:id/reject` | `POST` | Protected | Decline workspace invitation |
| `/api/files/workspace/:workspaceId` | `GET` | Protected | Fetch file tree for workspace |
| `/api/files/:id` | `GET` | Protected | Fetch file content |
| `/api/files` | `POST` | Protected | Create file or directory |
| `/api/files/:id` | `PUT` | Protected | Update file name or content |
| `/api/files/:id` | `DELETE` | Protected | Delete file or recursive folder |
| `/api/workspaces/:id/messages` | `GET` | Protected | Fetch message history |

For exhaustive request/response schemas, validation rules, and error codes, refer to [docs/api.md](docs/api.md).

---

## 16. Testing Instructions

### 16.1 Backend Automated Test Suite
CodeCollab features a comprehensive automated test suite covering all 10 project phases with 105 distinct integration and security tests.

To run the backend test suite:
```bash
cd codecollab/backend
npm test
```
**Test Coverage Breakdown (105 Tests Passing):**
- **Authentication**: Registration, password length enforcement, duplicate email rejection, login validation, JWT issuance, profile retrieval, token rejection, password hash security.
- **Workspaces & Membership**: Workspace creation, automatic owner assignment, workspace listing, membership listing, update authorization, member removal, cascade deletion.
- **Invitations**: Send invitation, prevent duplicate pending invites, list invites, accept invite, decline invite.
- **File System**: Create root/nested files, sibling collision rejection, read content, update content, rename file, recursive folder deletion, unauthorized access prevention.
- **Socket.IO Room & Presence**: Handshake authentication rejection, room joining, presence state snapshot, user online/offline, active file selection, editor focus/blur, editor typing indicator.
- **Team Chat**: Send message with ack, broadcast message, pagination, message length limits, typing indicator.
- **Real-Time Code Sync**: Broadcast code changes, reject unauthorized edits, reject updates to folders, reject non-existent files.
- **Security & Authorization Audit**: MongoDB injection testing, malformed token injection, cross-workspace data leakage audit, password hash leakage audit.

### 16.2 Frontend Responsive Layout Verification
To verify the responsive Monaco Editor layout rules, container constraints, and build integrity:
```bash
cd codecollab/frontend
node test_responsive_layout.cjs
```

### 16.3 Production Frontend Build
To verify the complete frontend production compilation:
```bash
cd codecollab/frontend
npm run build
```

---

## 17. Security Measures & Auditing

- **Password Encryption**: All passwords hashed using `bcrypt` (10 rounds). Passwords and password hashes are never logged.
- **JWT Protection**: Tokens signed with HS256 using an environment-stored secret.
- **Projection Hardening**: The `User` Mongoose schema enforces `passwordHash: { select: false }` to prevent accidental credential leakage.
- **Dual-Layer Authorization**: Security checks are enforced independently at both the REST controller layer and the Socket.IO event handler layer.
- **Cascade Purging**: Deletion of a workspace immediately deletes all child files, members, invites, and chat logs, preventing orphaned data.
- **Sanitized Error Messaging**: Generic error messages (`"Invalid email or password"`) prevent user enumeration attacks.

---

## 18. Known Limitations

- **Conflict Resolution Strategy**: CodeCollab utilizes a debounced last-write-wins (LWW) synchronization strategy for Phase 9 real-time editing. Concurrent character-level edits to the exact same line within 250ms can cause interleaving.
- **Large File Handling**: Files are stored as string documents in MongoDB; files exceeding 8MB are not recommended.
- **Offline Mode**: Full offline editing with automatic reconciliation is not supported; an active WebSocket connection is required for live collaboration.

---

## 19. Future Enhancements

- **CRDT / Operational Transformation**: Integration of Yjs or Automerge for conflict-free distributed editing.
- **In-Browser Terminal & Container Execution**: Integration with WebContainers or Docker containers for code execution.
- **Audio & Video Pair Programming**: Integrated WebRTC voice/video channels.
- **Git Integration**: Push, pull, and commit directly to GitHub, GitLab, or Bitbucket.
- **AI Pair Programmer**: Integrated code explanation, completion, and automated test generation.

---

## License

This project is open-source under the MIT License.
