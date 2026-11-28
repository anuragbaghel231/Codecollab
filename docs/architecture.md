# CodeCollab Architecture Documentation

## 1. High-Level System Overview

CodeCollab is a full-stack, real-time collaborative development environment designed for distributed software engineering teams. The platform couples an Express/Node.js REST and WebSocket backend with a React 18, Tailwind CSS, and Monaco Editor frontend. Persistence is handled by MongoDB via Mongoose, providing schema enforcement, relational modeling, and cascade deletions.

```
+-----------------------------------------------------------------------+
|                              Client Layer                             |
|  +------------------+  +-------------------+  +--------------------+  |
|  |  React Frontend  |  |   Monaco Editor   |  |  Socket.IO Client  |  |
|  +------------------+  +-------------------+  +--------------------+  |
+-----------------------------------------------------------------------+
                     | REST API                | WebSockets
                     | (JSON / JWT)            | (Rooms / Bi-directional)
                     v                         v
+-----------------------------------------------------------------------+
|                           Application Server                          |
|  +-----------------------------------------------------------------+  |
|  |                Express HTTP Server (Port 5000)                  |  |
|  |  - Auth Routes (/api/auth) - Passport & JWT                     |  |
|  |  - Workspaces (/api/workspaces)                                 |  |
|  |  - File System (/api/files)                                     |  |
|  |  - Invitations (/api/invitations)                               |  |
|  |  - Chat Messages (/api/workspaces/:id/messages)                 |  |
|  +-----------------------------------------------------------------+  |
|  +-----------------------------------------------------------------+  |
|  |                Socket.IO Server Engine (v4)                     |  |
|  |  - JWT Handshake Authentication Middleware                      |  |
|  |  - Workspace Room Isolation (`workspace:<id>`)                  |  |
|  |  - Real-Time Code Sync Engine (`file:code-change`)              |  |
|  |  - Presence & Focus Tracking                                    |  |
|  |  - Persistent Chat Broadcasting                                 |  |
|  +-----------------------------------------------------------------+  |
+-----------------------------------------------------------------------+
                                   | Mongoose ODM
                                   v
+-----------------------------------------------------------------------+
|                            Database Layer                             |
|                           MongoDB Atlas /                             |
|                        Local MongoDB Instance                         |
|   (Users, Workspaces, WorkspaceMembers, Files, Invitations, Messages) |
+-----------------------------------------------------------------------+
```

---

## 2. Request & Communication Lifecycle

### 2.1 HTTP REST Request Flow
1. **Client Request**: The React application issues an HTTP request via the configured Axios client (`frontend/src/services/api.js`).
2. **Authorization Header**: If the client holds a JSON Web Token in `localStorage`, the request includes the `Authorization: Bearer <token>` header.
3. **CORS & JSON Parsing**: The Express pipeline processes CORS validation against `CLIENT_URL` and parses the JSON payload.
4. **Authentication Middleware**: Protected routes pass through `verifyToken` middleware (`backend/middleware/auth.js`), which verifies the JWT signature, decodes user credentials, and populates `req.user`.
5. **Authorization Verification**: Controllers verify whether `req.user._id` possesses the appropriate workspace membership or ownership privileges via `WorkspaceMember.findOne({ workspaceId, userId })`.
6. **Controller Execution**: The controller executes database operations through Mongoose models.
7. **Structured Response**: Standard JSON responses are formatted with `{ success: true, ... }` or `{ success: false, message: ... }`.

### 2.2 WebSocket Communication Pipeline
1. **Connection Handshake**: When the client establishes a Socket.IO connection, the JWT is passed in `socket.handshake.auth.token`.
2. **Socket Authentication Middleware**: `backend/sockets/socketAuth.js` validates the token with `jwt.verify`. Sockets without valid tokens are immediately rejected with an `Authentication error`.
3. **Identity Binding**: The authenticated user document is attached to `socket.user`.
4. **Room Scoping**: Upon joining a workspace (`workspace:join`), the server verifies workspace membership before adding the socket to the room `workspace:${workspaceId}`.
5. **Event Dispatch & Acknowledgement**: Events (code changes, chat messages, typing events) validate workspace affiliation and document existence before broadcasting to other members in the room (`socket.to(room).emit(...)`). Acknowledgement callbacks notify the sender of success or error.

---

## 3. Real-Time Room & Membership Isolation

To ensure privacy, strict authorization, and data safety across collaborative sessions:
- **Zero Cross-Workspace Leakage**: Sockets can only join rooms corresponding to workspaces where they hold active membership (`OWNER` or `MEMBER`).
- **Sender Exclusion**: Real-time broadcasts (e.g., `file:code-update`, `chat:typing`) use `socket.to(room).emit(...)` so that the initiating client does not receive an echo of its own changes.
- **Immediate Disconnect Cleanup**: When a socket disconnects, the server clears in-memory presence tracking, emits `presence:user-offline` to all subscribed workspace rooms, and purges room bindings.

---

## 4. Frontend Component Architecture

The frontend is structured into modular layers adhering to separation of concerns:

- **Context Providers (`src/context/`)**:
  - `AuthContext`: Manages login/registration state, token persistence, user profile caching, and automatic logout on 401.
  - `SocketContext`: Manages the singleton Socket.IO instance, connection lifecycle, reconnection handlers, and real-time presence/typing state.
- **Pages (`src/pages/`)**:
  - `Login.jsx` & `Register.jsx`: Form validation, authentication entry points, accessible controls.
  - `Dashboard.jsx`: Workspace listing, workspace creation modal, invitations inbox, real-time search filter.
  - `WorkspaceDetails.jsx`: Main collaborative IDE cockpit integrating file explorer, code editor, chat drawer, and presence list.
- **Component Modules (`src/components/`)**:
  - `Editor/`: `CodeEditor.jsx` (Monaco wrapper with `automaticLayout: true` and responsive styling), `EditorPane.jsx` (state, debounce, save logic), `EditorToolbar.jsx` (file indicator, language badge, save status), `UnsavedChangesModal.jsx` (discard confirmation).
  - `FileTree/`: `FileExplorer.jsx` (nested hierarchy, context menus, create/rename/delete modals), `FileContentView.jsx` (editor container).
  - `Chat/`: `ChatPanel.jsx` (persisted messages, auto-scroll, typing debouncing, responsive layout).
  - `Members/`: `PresenceList.jsx` (online dots, viewing/editing status, typing indicators).
