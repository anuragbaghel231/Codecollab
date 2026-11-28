# CodeCollab REST API Reference

Base URL: `http://localhost:5000/api`  
Authentication: Bearer Token via `Authorization: Bearer <jwt_token>` header on all protected routes.

---

## 1. Authentication Endpoints

### 1.1 Register User
- **Method / Route**: `POST /auth/register`
- **Access**: Public
- **Request Body**:
  ```json
  {
    "name": "Jane Doe",
    "email": "jane@example.com",
    "password": "securepassword123"
  }
  ```
- **Validation**:
  - `name`: Required, non-empty string.
  - `email`: Required, valid normalized lowercase email address.
  - `password`: Required, minimum 6 characters.
- **Success Response** (`201 Created`):
  ```json
  {
    "success": true,
    "message": "User registered successfully",
    "user": {
      "_id": "6742a1b2c3d4e5f6a7b8c9d0",
      "name": "Jane Doe",
      "email": "jane@example.com",
      "createdAt": "2026-11-24T12:00:00.000Z"
    }
  }
  ```
- **Error Responses**:
  - `400 Bad Request`: `{ "success": false, "message": "Email is already registered" }`
  - `400 Bad Request`: `{ "success": false, "message": "Password must be at least 6 characters" }`

### 1.2 Login User
- **Method / Route**: `POST /auth/login`
- **Access**: Public
- **Request Body**:
  ```json
  {
    "email": "jane@example.com",
    "password": "securepassword123"
  }
  ```
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "message": "Login successful",
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "user": {
      "_id": "6742a1b2c3d4e5f6a7b8c9d0",
      "name": "Jane Doe",
      "email": "jane@example.com"
    }
  }
  ```
- **Error Responses**:
  - `401 Unauthorized`: `{ "success": false, "message": "Invalid email or password" }`

### 1.3 Get Current User Profile
- **Method / Route**: `GET /auth/me`
- **Access**: Protected
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "user": {
      "_id": "6742a1b2c3d4e5f6a7b8c9d0",
      "name": "Jane Doe",
      "email": "jane@example.com"
    }
  }
  ```
- **Error Responses**:
  - `401 Unauthorized`: `{ "success": false, "message": "Access token is missing or invalid" }`

---

## 2. Workspace Endpoints

### 2.1 Create Workspace
- **Method / Route**: `POST /workspaces`
- **Access**: Protected
- **Request Body**:
  ```json
  {
    "name": "Distributed Systems Lab",
    "description": "Collaborative project workspace"
  }
  ```
- **Behavior**: Creates workspace document, sets `owner: req.user._id`, and automatically creates `WorkspaceMember` record with `role: "OWNER"`.
- **Success Response** (`201 Created`):
  ```json
  {
    "success": true,
    "workspace": {
      "_id": "6743b2c3d4e5f6a7b8c9d0e1",
      "name": "Distributed Systems Lab",
      "description": "Collaborative project workspace",
      "owner": "6742a1b2c3d4e5f6a7b8c9d0",
      "role": "OWNER",
      "createdAt": "2026-11-24T12:05:00.000Z"
    }
  }
  ```

### 2.2 List User Workspaces
- **Method / Route**: `GET /workspaces`
- **Access**: Protected
- **Behavior**: Retrieves all workspaces where the authenticated user is either the `OWNER` or a `MEMBER`.
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "workspaces": [
      {
        "_id": "6743b2c3d4e5f6a7b8c9d0e1",
        "name": "Distributed Systems Lab",
        "description": "Collaborative project workspace",
        "owner": {
          "_id": "6742a1b2c3d4e5f6a7b8c9d0",
          "name": "Jane Doe",
          "email": "jane@example.com"
        },
        "role": "OWNER",
        "createdAt": "2026-11-24T12:05:00.000Z"
      }
    ]
  }
  ```

### 2.3 Get Workspace By ID
- **Method / Route**: `GET /workspaces/:id`
- **Access**: Protected (Requires membership)
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "workspace": {
      "_id": "6743b2c3d4e5f6a7b8c9d0e1",
      "name": "Distributed Systems Lab",
      "description": "Collaborative project workspace",
      "owner": {
        "_id": "6742a1b2c3d4e5f6a7b8c9d0",
        "name": "Jane Doe",
        "email": "jane@example.com"
      },
      "role": "OWNER"
    }
  }
  ```
- **Error Responses**:
  - `403 Forbidden`: `{ "success": false, "message": "Access denied. You are not a member of this workspace" }`
  - `404 Not Found`: `{ "success": false, "message": "Workspace not found" }`

### 2.4 Update Workspace
- **Method / Route**: `PUT /workspaces/:id`
- **Access**: Protected (Owner only)
- **Request Body**:
  ```json
  {
    "name": "Updated Workspace Name",
    "description": "Updated description"
  }
  ```
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "workspace": {
      "_id": "6743b2c3d4e5f6a7b8c9d0e1",
      "name": "Updated Workspace Name",
      "description": "Updated description"
    }
  }
  ```

### 2.5 Delete Workspace
- **Method / Route**: `DELETE /workspaces/:id`
- **Access**: Protected (Owner only)
- **Behavior**: Cascades deletion across all associated `WorkspaceMember`, `File`, `Invitation`, and `Message` documents.
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "message": "Workspace deleted successfully"
  }
  ```

### 2.6 List Workspace Members
- **Method / Route**: `GET /workspaces/:id/members`
- **Access**: Protected (Requires membership)
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "members": [
      {
        "memberId": "6744c3d4e5f6a7b8c9d0e1f2",
        "role": "OWNER",
        "joinedAt": "2026-11-24T12:05:00.000Z",
        "user": {
          "_id": "6742a1b2c3d4e5f6a7b8c9d0",
          "name": "Jane Doe",
          "email": "jane@example.com"
        }
      }
    ]
  }
  ```

### 2.7 Remove Workspace Member
- **Method / Route**: `DELETE /workspaces/:id/members/:userId`
- **Access**: Protected (Owner only, cannot remove self)
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "message": "Member removed successfully"
  }
  ```

---

## 3. Workspace Invitations Endpoints

### 3.1 Send Invitation
- **Method / Route**: `POST /workspaces/:id/invitations`
- **Access**: Protected (Owner only)
- **Request Body**:
  ```json
  {
    "email": "collaborator@example.com"
  }
  ```
- **Success Response** (`201 Created`):
  ```json
  {
    "success": true,
    "message": "Invitation sent successfully",
    "invitation": {
      "_id": "6745d4e5f6a7b8c9d0e1f2a3",
      "workspace": "6743b2c3d4e5f6a7b8c9d0e1",
      "invitee": "6742a1b2c3d4e5f6a7b8c9d1",
      "inviter": "6742a1b2c3d4e5f6a7b8c9d0",
      "status": "PENDING"
    }
  }
  ```

### 3.2 List Pending Invitations For Current User
- **Method / Route**: `GET /invitations`
- **Access**: Protected
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "invitations": [
      {
        "_id": "6745d4e5f6a7b8c9d0e1f2a3",
        "workspace": {
          "_id": "6743b2c3d4e5f6a7b8c9d0e1",
          "name": "Distributed Systems Lab",
          "description": "Collaborative project workspace"
        },
        "inviter": {
          "_id": "6742a1b2c3d4e5f6a7b8c9d0",
          "name": "Jane Doe",
          "email": "jane@example.com"
        },
        "status": "PENDING",
        "createdAt": "2026-11-24T12:10:00.000Z"
      }
    ]
  }
  ```

### 3.3 Accept Invitation
- **Method / Route**: `POST /invitations/:id/accept`
- **Access**: Protected
- **Behavior**: Marks invitation as `ACCEPTED` and inserts a `WorkspaceMember` record with role `MEMBER`.
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "message": "Invitation accepted successfully"
  }
  ```

### 3.4 Reject Invitation
- **Method / Route**: `POST /invitations/:id/reject`
- **Access**: Protected
- **Behavior**: Marks invitation as `REJECTED`.
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "message": "Invitation declined"
  }
  ```

---

## 4. File System Endpoints

### 4.1 List Workspace Files (Hierarchical / Flat Tree)
- **Method / Route**: `GET /files/workspace/:workspaceId`
- **Access**: Protected (Requires membership)
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "files": [
      {
        "_id": "6746e5f6a7b8c9d0e1f2a3b4",
        "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
        "name": "src",
        "type": "FOLDER",
        "parentId": null,
        "createdAt": "2026-11-24T12:15:00.000Z"
      },
      {
        "_id": "6747f6a7b8c9d0e1f2a3b4c5",
        "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
        "name": "index.js",
        "type": "FILE",
        "parentId": "6746e5f6a7b8c9d0e1f2a3b4",
        "createdAt": "2026-11-24T12:16:00.000Z",
        "updatedAt": "2026-11-24T12:16:00.000Z"
      }
    ]
  }
  ```

### 4.2 Get File Content By ID
- **Method / Route**: `GET /files/:id`
- **Access**: Protected (Requires membership)
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "file": {
      "_id": "6747f6a7b8c9d0e1f2a3b4c5",
      "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
      "name": "index.js",
      "type": "FILE",
      "content": "console.log('Hello CodeCollab');\n",
      "parentId": "6746e5f6a7b8c9d0e1f2a3b4",
      "createdAt": "2026-11-24T12:16:00.000Z",
      "updatedAt": "2026-11-24T12:16:00.000Z"
    }
  }
  ```

### 4.3 Create File or Folder
- **Method / Route**: `POST /files`
- **Access**: Protected (Requires membership)
- **Request Body**:
  ```json
  {
    "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
    "name": "server.js",
    "type": "FILE",
    "parentId": null,
    "content": "const express = require('express');\n"
  }
  ```
- **Validation**: Enforces unique sibling names within the same folder parent.
- **Success Response** (`201 Created`):
  ```json
  {
    "success": true,
    "file": {
      "_id": "6748a7b8c9d0e1f2a3b4c5d6",
      "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
      "name": "server.js",
      "type": "FILE",
      "parentId": null,
      "content": "const express = require('express');\n"
    }
  }
  ```

### 4.4 Update File Name or Content
- **Method / Route**: `PUT /files/:id`
- **Access**: Protected (Requires membership)
- **Request Body**:
  ```json
  {
    "name": "app.js",
    "content": "const app = express();\n"
  }
  ```
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "file": {
      "_id": "6748a7b8c9d0e1f2a3b4c5d6",
      "name": "app.js",
      "content": "const app = express();\n",
      "updatedAt": "2026-11-24T12:20:00.000Z"
    }
  }
  ```

### 4.5 Delete File or Folder
- **Method / Route**: `DELETE /files/:id`
- **Access**: Protected (Requires membership)
- **Behavior**: If target is a `FOLDER`, recursively deletes all nested descendant files and subfolders.
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "message": "File or directory deleted successfully",
    "deletedCount": 3
  }
  ```

---

## 5. Workspace Team Chat Endpoints

### 5.1 Fetch Chat Message History
- **Method / Route**: `GET /workspaces/:id/messages`
- **Access**: Protected (Requires membership)
- **Query Parameters**:
  - `limit` (default: 50): Number of messages to retrieve.
  - `before` (optional ISO timestamp): Pagination cursor for older messages.
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "messages": [
      {
        "_id": "6749b8c9d0e1f2a3b4c5d6e7",
        "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
        "sender": {
          "_id": "6742a1b2c3d4e5f6a7b8c9d0",
          "name": "Jane Doe",
          "email": "jane@example.com"
        },
        "content": "Hey team, welcome to CodeCollab!",
        "createdAt": "2026-11-24T12:25:00.000Z"
      }
    ]
  }
  ```

### 5.2 Post Chat Message (REST Fallback)
- **Method / Route**: `POST /workspaces/:id/messages`
- **Access**: Protected (Requires membership)
- **Request Body**:
  ```json
  {
    "content": "Working on the login endpoint now."
  }
  ```
- **Success Response** (`201 Created`):
  ```json
  {
    "success": true,
    "message": {
      "_id": "674ac9d0e1f2a3b4c5d6e7f8",
      "workspaceId": "6743b2c3d4e5f6a7b8c9d0e1",
      "sender": {
        "_id": "6742a1b2c3d4e5f6a7b8c9d0",
        "name": "Jane Doe",
        "email": "jane@example.com"
      },
      "content": "Working on the login endpoint now.",
      "createdAt": "2026-11-24T12:26:00.000Z"
    }
  }
  ```
