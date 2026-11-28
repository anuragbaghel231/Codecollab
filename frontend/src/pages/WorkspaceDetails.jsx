import React, { useState, useEffect, useCallback, useContext } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import api from '../services/api';
import { AuthContext } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import Navbar from '../components/Navbar';
import FileExplorer from '../components/FileTree/FileExplorer';
import FileContentView from '../components/FileTree/FileContentView';
import UnsavedChangesModal from '../components/Editor/UnsavedChangesModal';
import PresenceList from '../components/Members/PresenceList';
import ChatPanel from '../components/Chat/ChatPanel';
import {
  FiArrowLeft,
  FiUsers,
  FiUserPlus,
  FiTrash2,
  FiEdit2,
  FiEdit3,
  FiShield,
  FiAlertCircle,
  FiCheck,
  FiClock,
  FiMail,
  FiX,
  FiInfo,
  FiCode,
  FiWifi,
  FiWifiOff,
  FiFolder,
  FiChevronDown,
  FiChevronRight,
  FiMessageSquare,
} from 'react-icons/fi';

const WorkspaceDetails = () => {
  const { id: workspaceId } = useParams();
  const navigate = useNavigate();
  const { user: currentUser } = useContext(AuthContext);
  const {
    isConnected,
    connectionStatus,
    connectionError,
    joinWorkspace,
    leaveWorkspace,
    presenceUsers = {},
  } = useSocket();

  const [workspace, setWorkspace] = useState(null);
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState({ text: '', type: '' });

  // Responsive File Explorer Sidebar state (desktop defaults open, tablet/mobile collapsible)
  const [isFileExplorerOpen, setIsFileExplorerOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth >= 1024;
    }
    return true;
  });

  // Responsive Side Chat Drawer state (desktop collapsible alongside editor)
  const [isSideChatOpen, setIsSideChatOpen] = useState(false);

  // Phase 6 Socket.IO Workspace Room Status
  const [roomStatus, setRoomStatus] = useState('joining'); // 'joining' | 'joined' | 'error' | 'disconnected'
  const [roomError, setRoomError] = useState('');

  // Phase 4 & 5 File System & Editor State
  const [activeTab, setActiveTab] = useState('files'); // 'files' | 'members'
  const [selectedFile, setSelectedFile] = useState(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [pendingFile, setPendingFile] = useState(null);
  const [showUnsavedModal, setShowUnsavedModal] = useState(false);

  // Invite member form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [inviteSuccess, setInviteSuccess] = useState('');

  // Edit workspace modal/inline state
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Removing member state
  const [removingUserId, setRemovingUserId] = useState(null);

  // Intercept file selection if unsaved changes exist
  const handleSelectFile = (file) => {
    if (!file || file.type === 'FOLDER') return;
    if (selectedFile && selectedFile._id === file._id) return;

    if (hasUnsavedChanges) {
      setPendingFile(file);
      setShowUnsavedModal(true);
      return;
    }

    setSelectedFile(file);
  };

  const handleConfirmDiscard = () => {
    setShowUnsavedModal(false);
    setHasUnsavedChanges(false);
    if (pendingFile) {
      setSelectedFile(pendingFile);
      setPendingFile(null);
    }
  };

  const handleCancelSwitch = () => {
    setShowUnsavedModal(false);
    setPendingFile(null);
  };

  // Warn on tab closing if there are unsaved edits
  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const handleFileDeleted = (deletedId, allDeletedIds) => {
    if (selectedFile && allDeletedIds && allDeletedIds.has(selectedFile._id)) {
      setSelectedFile(null);
      setHasUnsavedChanges(false);
    } else if (selectedFile && selectedFile._id === deletedId) {
      setSelectedFile(null);
      setHasUnsavedChanges(false);
    }
  };

  const handleFileRenamed = (updatedFile) => {
    if (selectedFile && selectedFile._id === updatedFile._id) {
      setSelectedFile((prev) => ({ ...prev, name: updatedFile.name }));
    }
  };

  const handleFileContentSaved = (updatedFile) => {
    if (selectedFile && selectedFile._id === updatedFile._id) {
      setSelectedFile((prev) => ({
        ...prev,
        content: updatedFile.content,
        updatedAt: updatedFile.updatedAt,
      }));
    }
  };

  const showFeedback = (text, type = 'success') => {
    setFeedback({ text, type });
    setTimeout(() => setFeedback({ text: '', type: '' }), 4500);
  };

  const fetchWorkspaceAndMembers = useCallback(async () => {
    try {
      setLoading(true);
      setError('');

      const [wsRes, membersRes] = await Promise.all([
        api.get(`/workspaces/${workspaceId}`),
        api.get(`/workspaces/${workspaceId}/members`),
      ]);

      setWorkspace(wsRes.data.workspace);
      setEditName(wsRes.data.workspace.name);
      setEditDescription(wsRes.data.workspace.description || '');
      setMembers(membersRes.data.members || []);
    } catch (err) {
      console.error('Error fetching workspace details:', err);
      const msg = err.response?.data?.message || 'Failed to load workspace details.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    fetchWorkspaceAndMembers();
  }, [fetchWorkspaceAndMembers]);

  // Phase 6: Socket.IO Workspace Room Lifecycle Management
  useEffect(() => {
    if (!workspaceId || loading || error) return;

    if (!isConnected) {
      setRoomStatus('disconnected');
      return;
    }

    let isMounted = true;
    setRoomStatus('joining');
    setRoomError('');

    joinWorkspace(workspaceId).then((response) => {
      if (!isMounted) return;
      if (response?.success) {
        setRoomStatus('joined');
        setRoomError('');
      } else {
        setRoomStatus('error');
        setRoomError(response?.message || 'Failed to join workspace room');
      }
    });

    return () => {
      isMounted = false;
      leaveWorkspace(workspaceId);
    };
  }, [workspaceId, isConnected, loading, error, joinWorkspace, leaveWorkspace]);

  const handleUpdateWorkspace = async (e) => {
    e.preventDefault();
    if (!editName.trim()) {
      showFeedback('Workspace name cannot be empty', 'error');
      return;
    }

    try {
      setSavingEdit(true);
      const res = await api.put(`/workspaces/${workspaceId}`, {
        name: editName.trim(),
        description: editDescription.trim(),
      });
      setWorkspace((prev) => ({
        ...prev,
        name: res.data.workspace.name,
        description: res.data.workspace.description,
      }));
      setIsEditing(false);
      showFeedback('Workspace details updated successfully!', 'success');
    } catch (err) {
      console.error('Error updating workspace:', err);
      showFeedback(
        err.response?.data?.message || 'Failed to update workspace.',
        'error'
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteWorkspace = async () => {
    const confirmed = window.confirm(
      `Are you sure you want to delete "${workspace.name}"? This will permanently delete the workspace and all memberships.`
    );
    if (!confirmed) return;

    try {
      await api.delete(`/workspaces/${workspaceId}`);
      navigate('/dashboard');
    } catch (err) {
      console.error('Error deleting workspace:', err);
      showFeedback(
        err.response?.data?.message || 'Failed to delete workspace.',
        'error'
      );
    }
  };

  const handleSendInvitation = async (e) => {
    e.preventDefault();
    setInviteError('');
    setInviteSuccess('');

    const trimmedEmail = inviteEmail.trim().toLowerCase();
    if (!trimmedEmail) {
      setInviteError('Please enter a valid user email address');
      return;
    }

    try {
      setInviting(true);
      await api.post(`/workspaces/${workspaceId}/invitations`, {
        email: trimmedEmail,
      });
      setInviteSuccess(`Invitation sent successfully to ${trimmedEmail}!`);
      setInviteEmail('');
    } catch (err) {
      console.error('Error sending invitation:', err);
      setInviteError(
        err.response?.data?.message || 'Failed to send invitation.'
      );
    } finally {
      setInviting(false);
    }
  };

  const handleRemoveMember = async (memberUserId, memberName) => {
    const confirmed = window.confirm(
      `Remove ${memberName} from this workspace?`
    );
    if (!confirmed) return;

    try {
      setRemovingUserId(memberUserId);
      await api.delete(`/workspaces/${workspaceId}/members/${memberUserId}`);
      setMembers((prev) => prev.filter((m) => m.user._id !== memberUserId));
      showFeedback(`Removed ${memberName} from workspace.`, 'success');
    } catch (err) {
      console.error('Error removing member:', err);
      showFeedback(
        err.response?.data?.message || 'Failed to remove member.',
        'error'
      );
    } finally {
      setRemovingUserId(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col">
        <Navbar />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 w-full flex justify-center">
          <div className="flex items-center space-x-3 text-gray-500">
            <svg className="animate-spin h-6 w-6 text-indigo-600" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
            </svg>
            <span className="font-medium text-base">Loading workspace details...</span>
          </div>
        </div>
      </div>
    );
  }

  if (error || !workspace) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col">
        <Navbar />
        <div className="max-w-xl mx-auto px-4 py-16 text-center">
          <div className="w-16 h-16 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <FiAlertCircle className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-gray-900 mb-2">Workspace Unavailable</h2>
          <p className="text-sm text-gray-600 mb-6">{error || 'This workspace does not exist or you do not have permission to view it.'}</p>
          <Link
            to="/dashboard"
            className="inline-flex items-center space-x-2 px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 transition"
          >
            <FiArrowLeft className="w-4 h-4" />
            <span>Return to Dashboard</span>
          </Link>
        </div>
      </div>
    );
  }

  const isOwner = workspace.role === 'OWNER';
  const onlineCount = members.filter((m) => presenceUsers[m.user._id]?.isOnline).length;
  const activeTypingUsers = Object.values(presenceUsers || {}).filter(
    (u) => u.userId !== currentUser?._id && u.isOnline && u.isTyping
  );

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full grow space-y-6">
        {/* Breadcrumb & Navigation */}
        <div className="flex items-center space-x-2 text-sm text-gray-500">
          <Link to="/dashboard" className="hover:text-indigo-600 transition flex items-center space-x-1">
            <FiArrowLeft className="w-4 h-4" />
            <span>Dashboard</span>
          </Link>
          <span>/</span>
          <span className="text-gray-900 font-medium truncate max-w-xs">{workspace.name}</span>
        </div>

        {/* Real-Time Typing Notification Banner (Phase 7) */}
        {activeTypingUsers.length > 0 && (
          <div className="p-3 bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-xl flex items-center space-x-2.5 text-xs font-medium animate-pulse shadow-2xs">
            <FiEdit3 className="w-4 h-4 text-indigo-600 shrink-0" />
            <span>
              {activeTypingUsers.map((u) => u.name).join(', ')}{' '}
              {activeTypingUsers.length === 1 ? 'is' : 'are'} typing code
              {activeTypingUsers[0]?.typingFileName || activeTypingUsers[0]?.activeFile?.fileName
                ? ` in ${activeTypingUsers[0].typingFileName || activeTypingUsers[0].activeFile?.fileName}`
                : ''}...
            </span>
          </div>
        )}

        {/* Global Feedback Banner */}
        {feedback.text && (
          <div
            className={`p-4 rounded-xl border flex items-center justify-between transition-all ${
              feedback.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <div className="flex items-center space-x-2 text-sm font-medium">
              <FiCheck className="w-5 h-5 shrink-0" />
              <span>{feedback.text}</span>
            </div>
            <button onClick={() => setFeedback({ text: '', type: '' })} className="p-1 text-gray-500">
              <FiX className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Workspace Metadata Header Card */}
        <div className="bg-white rounded-2xl border border-gray-200 p-6 sm:p-8 shadow-xs">
          {isEditing ? (
            <form onSubmit={handleUpdateWorkspace} className="space-y-4">
              <div>
                <label htmlFor="edit-ws-name" className="block text-sm font-medium text-gray-700 mb-1">
                  Workspace Name
                </label>
                <input
                  id="edit-ws-name"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none transition"
                  required
                />
              </div>
              <div>
                <label htmlFor="edit-ws-desc" className="block text-sm font-medium text-gray-700 mb-1">
                  Description
                </label>
                <textarea
                  id="edit-ws-desc"
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none resize-none transition"
                />
              </div>
              <div className="flex space-x-3">
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 transition cursor-pointer"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  disabled={savingEdit}
                  className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-6">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">
                    {workspace.name}
                  </h1>
                  <span
                    className={`inline-flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                      isOwner
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    }`}
                  >
                    <FiShield className="w-3.5 h-3.5" />
                    <span>Your Role: {workspace.role}</span>
                  </span>

                  {/* Socket.IO Connection & Room Status Indicator */}
                  <span
                    className={`inline-flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-medium border ${
                      connectionStatus === 'connected' && roomStatus === 'joined'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : connectionStatus === 'connected' && roomStatus === 'joining'
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : connectionStatus === 'connecting'
                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                        : 'bg-gray-100 text-gray-700 border-gray-300'
                    }`}
                    title={
                      connectionError
                        ? `Connection error: ${connectionError}`
                        : roomError
                        ? `Room error: ${roomError}`
                        : `Socket: ${connectionStatus}, Room: ${roomStatus}`
                    }
                  >
                    {connectionStatus === 'connected' && roomStatus === 'joined' ? (
                      <>
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                        <FiWifi className="w-3.5 h-3.5" />
                        <span>Workspace joined</span>
                      </>
                    ) : connectionStatus === 'connected' && roomStatus === 'joining' ? (
                      <>
                        <svg className="animate-spin h-3.5 w-3.5 text-blue-600" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                        </svg>
                        <span>Joining workspace</span>
                      </>
                    ) : connectionStatus === 'connecting' ? (
                      <>
                        <svg className="animate-spin h-3.5 w-3.5 text-amber-600" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                        </svg>
                        <span>Connecting</span>
                      </>
                    ) : connectionStatus === 'error' || roomStatus === 'error' ? (
                      <>
                        <FiAlertCircle className="w-3.5 h-3.5 text-red-500" />
                        <span className="text-red-700">{roomError || connectionError || 'Connection error'}</span>
                      </>
                    ) : (
                      <>
                        <FiWifiOff className="w-3.5 h-3.5 text-gray-400" />
                        <span>Disconnected</span>
                      </>
                    )}
                  </span>
                </div>

                <p className="text-gray-600 text-sm sm:text-base max-w-3xl leading-relaxed">
                  {workspace.description || 'No description provided for this workspace.'}
                </p>

                <div className="flex flex-wrap items-center gap-4 text-xs text-gray-500 pt-2">
                  <span className="flex items-center space-x-1">
                    <FiClock className="w-3.5 h-3.5" />
                    <span>Created: {new Date(workspace.createdAt).toLocaleDateString()}</span>
                  </span>
                  <span>•</span>
                  <span>Owner: <strong className="font-medium text-gray-700">{workspace.owner?.name}</strong> ({workspace.owner?.email})</span>
                  <span>•</span>
                  <span>Total Members: <strong className="font-medium text-gray-700">{members.length}</strong></span>
                </div>
              </div>

              {/* Owner Action Buttons */}
              {isOwner && (
                <div className="flex items-center space-x-3 shrink-0">
                  <button
                    onClick={() => setIsEditing(true)}
                    className="inline-flex items-center space-x-1.5 px-3.5 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 transition shadow-2xs cursor-pointer"
                  >
                    <FiEdit2 className="w-4 h-4" />
                    <span>Edit Info</span>
                  </button>
                  <button
                    onClick={handleDeleteWorkspace}
                    className="inline-flex items-center space-x-1.5 px-3.5 py-2 border border-red-200 rounded-lg text-sm font-medium text-red-600 bg-red-50/50 hover:bg-red-50 hover:border-red-300 transition shadow-2xs cursor-pointer"
                  >
                    <FiTrash2 className="w-4 h-4" />
                    <span>Delete Workspace</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* View Mode Navigation Tabs */}
        <div className="flex items-center justify-between border-b border-gray-200">
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() => setActiveTab('files')}
              className={`inline-flex items-center space-x-2 px-4 py-2.5 text-sm font-medium border-b-2 transition cursor-pointer ${
                activeTab === 'files'
                  ? 'border-indigo-600 text-indigo-600 bg-white rounded-t-lg border-t border-l border-r border-gray-200 -mb-px'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              }`}
            >
              <FiCode className="w-4 h-4" />
              <span>Files & Editor</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`inline-flex items-center space-x-2 px-4 py-2.5 text-sm font-medium border-b-2 transition cursor-pointer ${
                activeTab === 'chat'
                  ? 'border-indigo-600 text-indigo-600 bg-white rounded-t-lg border-t border-l border-r border-gray-200 -mb-px'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              }`}
            >
              <FiMessageSquare className="w-4 h-4" />
              <span>Team Chat</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('members')}
              className={`inline-flex items-center space-x-2 px-4 py-2.5 text-sm font-medium border-b-2 transition cursor-pointer ${
                activeTab === 'members'
                  ? 'border-indigo-600 text-indigo-600 bg-white rounded-t-lg border-t border-l border-r border-gray-200 -mb-px'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              }`}
            >
              <FiUsers className="w-4 h-4" />
              <span>Members & Settings</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 font-normal">
                {onlineCount > 0 ? `${onlineCount} online / ` : ''}{members.length}
              </span>
            </button>
          </div>

          {activeTab === 'files' && (
            <button
              type="button"
              onClick={() => setIsSideChatOpen((prev) => !prev)}
              className={`hidden lg:inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer mb-1 ${
                isSideChatOpen
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                  : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
              }`}
              title="Toggle side chat alongside code editor"
            >
              <FiMessageSquare className="w-3.5 h-3.5" />
              <span>{isSideChatOpen ? 'Hide Side Chat' : 'Open Side Chat'}</span>
            </button>
          )}
        </div>

        {/* Tab 1: Files & Editor View */}
        {activeTab === 'files' && (
          <div className="w-full flex flex-col lg:flex-row gap-4 lg:gap-6 items-stretch min-w-0">
            {/* Mobile / Tablet File Explorer Toggle Header */}
            <div className="lg:hidden flex items-center justify-between bg-white px-4 py-2.5 rounded-xl border border-gray-200 shadow-2xs w-full">
              <button
                type="button"
                onClick={() => setIsFileExplorerOpen((prev) => !prev)}
                className="inline-flex items-center space-x-2 text-xs font-semibold text-gray-700 hover:text-indigo-600 transition cursor-pointer"
              >
                <FiFolder className="w-4 h-4 text-indigo-600" />
                <span>{isFileExplorerOpen ? 'Hide File Explorer' : 'Show File Explorer'}</span>
                {isFileExplorerOpen ? (
                  <FiChevronDown className="w-3.5 h-3.5 text-gray-400" />
                ) : (
                  <FiChevronRight className="w-3.5 h-3.5 text-gray-400" />
                )}
              </button>

              <div className="flex items-center space-x-3">
                {selectedFile ? (
                  <div className="flex items-center space-x-1.5 text-xs text-gray-500 font-mono truncate max-w-[140px]">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                    <span className="truncate">{selectedFile.name}</span>
                  </div>
                ) : (
                  <span className="text-xs text-gray-400">No file selected</span>
                )}

                <button
                  type="button"
                  onClick={() => setActiveTab('chat')}
                  className="inline-flex items-center space-x-1 px-2.5 py-1 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg text-xs font-medium transition cursor-pointer"
                  title="Open Chat"
                >
                  <FiMessageSquare className="w-3.5 h-3.5" />
                  <span>Chat</span>
                </button>
              </div>
            </div>

            {/* File Explorer Sidebar */}
            <div
              className={`w-full lg:w-72 xl:w-80 shrink-0 min-w-0 ${
                isFileExplorerOpen ? 'block' : 'hidden lg:block'
              }`}
            >
              <FileExplorer
                workspaceId={workspaceId}
                selectedFileId={selectedFile?._id}
                onSelectFile={(file) => {
                  handleSelectFile(file);
                  // On mobile/tablet (<1024px), collapse explorer on file selection so editor is visible
                  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                    setIsFileExplorerOpen(false);
                  }
                }}
                onFileDeleted={handleFileDeleted}
                onFileRenamed={handleFileRenamed}
              />
            </div>

            {/* Monaco Editor Container */}
            <div className="flex-1 w-full min-w-0 min-h-0 flex flex-col">
              <FileContentView
                workspaceId={workspaceId}
                selectedFile={selectedFile}
                onFileContentSaved={handleFileContentSaved}
                onUnsavedStatusChange={setHasUnsavedChanges}
                presenceUsers={presenceUsers}
                currentUser={currentUser}
              />
            </div>

            {/* Optional Collapsible Desktop Side Chat Panel */}
            {isSideChatOpen && (
              <div className="hidden lg:flex w-80 xl:w-96 shrink-0 min-w-0 flex-col h-[650px]">
                <ChatPanel
                  workspaceId={workspaceId}
                  currentUser={currentUser}
                  presenceUsers={presenceUsers}
                  onClose={() => setIsSideChatOpen(false)}
                />
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Team Chat Full View */}
        {activeTab === 'chat' && (
          <div className="w-full h-[650px] max-w-4xl mx-auto min-w-0 flex flex-col">
            <ChatPanel
              workspaceId={workspaceId}
              currentUser={currentUser}
              presenceUsers={presenceUsers}
            />
          </div>
        )}

        {/* Tab 2: Member Management Grid */}
        {activeTab === 'members' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Members List with Real-Time Presence (Left 2 Columns) */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
              <div className="flex items-center space-x-2">
                <FiUsers className="w-5 h-5 text-gray-500" />
                <h2 className="text-base font-semibold text-gray-900">Members ({members.length})</h2>
              </div>
              <span className="text-xs font-medium text-emerald-600 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                {onlineCount} {onlineCount === 1 ? 'member' : 'members'} online
              </span>
            </div>

            <PresenceList
              members={members}
              currentUser={currentUser}
              isOwner={isOwner}
              removingUserId={removingUserId}
              onRemoveMember={handleRemoveMember}
              presenceUsers={presenceUsers}
            />
          </div>

          {/* Right Column: Invite Form (Owner) or Info Box (Member) */}
          <div className="space-y-6">
            {isOwner ? (
              <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-xs">
                <div className="flex items-center space-x-2 mb-4">
                  <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg">
                    <FiUserPlus className="w-5 h-5" />
                  </div>
                  <h2 className="text-base font-semibold text-gray-900">Invite Collaborator</h2>
                </div>

                <p className="text-xs text-gray-500 mb-4 leading-relaxed">
                  Enter the email address of a registered CodeCollab user to invite them to this workspace.
                </p>

                {inviteSuccess && (
                  <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-start space-x-2">
                    <FiCheck className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{inviteSuccess}</span>
                  </div>
                )}

                {inviteError && (
                  <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start space-x-2">
                    <FiAlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{inviteError}</span>
                  </div>
                )}

                <form onSubmit={handleSendInvitation} className="space-y-3">
                  <div>
                    <label htmlFor="invite-email" className="block text-xs font-medium text-gray-700 mb-1">
                      User Email
                    </label>
                    <div className="relative">
                      <FiMail className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                      <input
                        id="invite-email"
                        type="email"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        placeholder="collaborator@example.com"
                        disabled={inviting}
                        className="w-full pl-9 pr-3.5 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-hidden transition"
                        required
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={inviting}
                    className="w-full py-2 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white rounded-lg text-sm font-medium shadow-xs transition flex items-center justify-center space-x-1.5 cursor-pointer"
                  >
                    {inviting ? (
                      <>
                        <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                        </svg>
                        <span>Sending Invite...</span>
                      </>
                    ) : (
                      <>
                        <FiUserPlus className="w-4 h-4" />
                        <span>Send Invitation</span>
                      </>
                    )}
                  </button>
                </form>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-xs">
                <div className="flex items-center space-x-2 mb-3 text-gray-700">
                  <FiInfo className="w-5 h-5 text-indigo-600" />
                  <h3 className="font-semibold text-sm">Member Privileges</h3>
                </div>
                <p className="text-xs text-gray-500 leading-relaxed">
                  You are participating as a <strong>MEMBER</strong>. You can view the workspace and team members. Only the workspace owner can invite new members or manage workspace settings.
                </p>
              </div>
            )}
          </div>
        </div>
        )}

        {/* Unsaved Changes Confirmation Modal */}
        <UnsavedChangesModal
          isOpen={showUnsavedModal}
          currentFileName={selectedFile?.name}
          targetFileName={pendingFile?.name}
          onCancel={handleCancelSwitch}
          onConfirmDiscard={handleConfirmDiscard}
        />
      </main>
    </div>
  );
};

export default WorkspaceDetails;
