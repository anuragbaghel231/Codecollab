# CodeCollab Socket.IO Events & Protocol Reference

CodeCollab utilizes Socket.IO (v4) for bidirectional, event-driven communication. All sockets connect to the root namespace and undergo strict JWT authentication during the initial handshake. Sockets join dedicated workspace rooms formatted as `workspace:<workspaceId>`.

---

## 1. Connection & Authentication Handshake

### 1.1 Handshake Configuration
When connecting, the client must pass the Bearer JWT in the `auth` payload:
```javascript
import { io } from 'socket.io-client';

const socket = io('http://localhost:5000', {
  auth: {
    token: localStorage.getItem('token'),
  },
  transports: ['websocket', 'polling'],
});
```

### 1.2 Authentication Middleware
`backend/sockets/socketAuth.js` intercepts all incoming connections:
- Extracts `socket.handshake.auth.token` or `Authorization` header.
- Decodes and validates signature via `jwt.verify(token, JWT_SECRET)`.
- Rejects unauthenticated connections with:
  `Error('Authentication error: Token not provided')` or `Error('Authentication error: Invalid token')`.
- Populates `socket.user` with `{ _id, name, email }`.

---

## 2. Workspace Room Lifecycle Events

### 2.1 Join Workspace
- **Event Name**: `workspace:join`
- **Direction**: Client to Server
- **Payload**:
  ```json
  {
    "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1"
  }
  ```
- **Server Validation**:
  1. Verifies socket authentication (`socket.user`).
  2. Verifies user holds valid membership (`OWNER` or `MEMBER`) in the workspace.
  3. Joins the socket to room `workspace:${workspaceId}`.
- **Acknowledgement Callback**:
  - Success: `{ "success": true, "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1" }`
  - Error: `{ "success": false, "message": "Access denied" }`
- **Broadcast Emitted**:
  - `presence:state` to the joining socket (complete snapshot of online users).
  - `presence:user-online` to all other room members.

### 2.2 Leave Workspace
- **Event Name**: `workspace:leave`
- **Direction**: Client to Server
- **Payload**:
  ```json
  {
    "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1"
  }
  ```
- **Server Behavior**:
  1. Leaves socket room `workspace:${workspaceId}`.
  2. Emits `presence:user-offline` to other room members.
- **Acknowledgement Callback**:
  `{ "success": true, "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1" }`

---

## 3. Presence & Focus Tracking Events

### 3.1 Initial Presence Snapshot
- **Event Name**: `presence:state`
- **Direction**: Server to Client (Joining socket only)
- **Payload**:
  ```json
  {
    "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
    "users": [
      {
        "userId": "6742a1b2c3d4e5f6a7b8c9d0",
        "name": "Jane Doe",
        "email": "jane@example.com",
        "isOnline": true,
        "activeFile": {
          "fileId": "6747f6a7b8c9d0e1f2a3b4c5",
          "fileName": "index.js",
          "status": "EDITING"
        },
        "isTyping": false,
        "typingFileId": null
      }
    ]
  }
  ```

### 3.2 User Online Broadcast
- **Event Name**: `presence:user-online`
- **Direction**: Server to Clients (`socket.to(room).emit`)
- **Payload**:
  ```json
  {
    "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
    "user": {
      "userId": "6742a1b2c3d4e5f6a7b8c9d0",
      "name": "Jane Doe",
      "email": "jane@example.com"
    }
  }
  ```

### 3.3 User Offline Broadcast
- **Event Name**: `presence:user-offline`
- **Direction**: Server to Clients (`socket.to(room).emit`)
- **Payload**:
  ```json
  {
    "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
    "userId": "6742a1b2c3d4e5f6a7b8c9d0"
  }
  ```

### 3.4 Active File Selected / Switched
- **Event Name**: `file:active`
- **Direction**: Client to Server
- **Payload**: `{ "workspaceId": "...", "fileId": "..." }`
- **Server Broadcast**: `presence:active-file`
  ```json
  {
    "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
    "userId": "6742a1b2c3d4e5f6a7b8c9d0",
    "userName": "Jane Doe",
    "fileId": "6747f6a7b8c9d0e1f2a3b4c5",
    "fileName": "index.js",
    "status": "VIEWING"
  }
  ```

### 3.5 Editor Focus / Blur
- **Events**: `editor:focus`, `editor:blur`
- **Direction**: Client to Server
- **Payload**: `{ "workspaceId": "...", "fileId": "..." }`
- **Server Behavior**: Updates status to `"EDITING"` on focus, reverts to `"VIEWING"` on blur, and broadcasts `presence:active-file`.

### 3.6 Editor Typing Activity
- **Events**: `editor:typing:start`, `editor:typing:stop`
- **Direction**: Client to Server (Debounced 1500ms inactivity timeout)
- **Payload**: `{ "workspaceId": "...", "fileId": "..." }`
- **Server Broadcast**: `presence:typing`
  ```json
  {
    "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
    "userId": "6742a1b2c3d4e5f6a7b8c9d0",
    "userName": "Jane Doe",
    "fileId": "6747f6a7b8c9d0e1f2a3b4c5",
    "fileName": "index.js",
    "isTyping": true
  }
  ```

---

## 4. Real-Time Code Synchronization (Phase 9)

### 4.1 Client Emits Code Change
- **Event Name**: `file:code-change`
- **Direction**: Client to Server (Debounced 250ms)
- **Payload**:
  ```json
  {
    "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
    "fileId": "6747f6a7b8c9d0e1f2a3b4c5",
    "content": "const express = require('express');\nconst app = express();\n"
  }
  ```
- **Server Validation Pipeline**:
  1. Socket authenticated? Yes (`socket.user`).
  2. User belongs to `workspaceId`? Yes (query `WorkspaceMember`).
  3. File exists and belongs to `workspaceId`? Yes (query `File`).
  4. Target is a `FILE` (not a `FOLDER`)? Yes.
  5. Content payload is a valid string? Yes.
- **Server Acknowledgement**:
  `{ "success": true, "fileId": "6747f6a7b8c9d0e1f2a3b4c5" }`

### 4.2 Server Broadcasts Code Update
- **Event Name**: `file:code-update`
- **Direction**: Server to Room (`socket.to("workspace:" + workspaceId).emit`)
- **Payload**:
  ```json
  {
    "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
    "fileId": "6747f6a7b8c9d0e1f2a3b4c5",
    "content": "const express = require('express');\nconst app = express();\n",
    "userId": "6742a1b2c3d4e5f6a7b8c9d0",
    "userName": "Jane Doe",
    "updatedAt": "2026-11-24T12:30:00.000Z"
  }
  ```
- **Client Handling**:
  - Ignores update if initiated by own `userId`.
  - Applies remote content to editor draft.
  - Preserves cursor and scroll position in Monaco Editor.
  - Updates unsaved status indicator accordingly.

---

## 5. Team Chat Events (Phase 8)

### 5.1 Send Chat Message
- **Event Name**: `chat:send`
- **Direction**: Client to Server
- **Payload**:
  ```json
  {
    "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
    "content": "Refactored the authentication middleware!"
  }
  ```
- **Server Behavior**:
  1. Verifies membership in workspace.
  2. Validates content length (max 2000 chars, non-empty).
  3. Persists document into MongoDB `Message` collection.
  4. Broadcasts `chat:message` to all members in `workspace:${workspaceId}`.
- **Acknowledgement Callback**:
  ```json
  {
    "success": true,
    "message": {
      "_id": "6749b8c9d0e1f2a3b4c5d6e7",
      "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
      "content": "Refactored the authentication middleware!",
      "sender": {
        "_id": "6742a1b2c3d4e5f6a7b8c9d0",
        "name": "Jane Doe",
        "email": "jane@example.com"
      },
      "createdAt": "2026-11-24T12:31:00.000Z"
    }
  }
  ```

### 5.2 Receive Chat Message
- **Event Name**: `chat:message`
- **Direction**: Server to All Clients in Room
- **Payload**: Identical to `message` object above.

### 5.3 Chat Typing Indicator
- **Events**: `chat:typing:start`, `chat:typing:stop`
- **Direction**: Client to Server
- **Payload**: `{ "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1" }`
- **Server Broadcast**: `chat:typing`
  ```json
  {
    "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
    "userId": "6742a1b2c3d4e5f6a7b8c9d0",
    "userName": "Jane Doe",
    "isTyping": true
  }
  ```
