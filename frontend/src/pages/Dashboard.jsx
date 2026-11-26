import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import Navbar from '../components/Navbar';
import CreateWorkspaceModal from '../components/CreateWorkspaceModal';
import {
  FiPlus,
  FiFolder,
  FiMail,
  FiCheck,
  FiX,
  FiTrash2,
  FiArrowRight,
  FiAlertCircle,
  FiClock,
  FiUser,
  FiShield,
  FiRefreshCw,
} from 'react-icons/fi';

const Dashboard = () => {
  const navigate = useNavigate();
  const [workspaces, setWorkspaces] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [loadingWorkspaces, setLoadingWorkspaces] = useState(true);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState({ text: '', type: '' });
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [processingInvId, setProcessingInvId] = useState(null);

  const fetchWorkspaces = useCallback(async () => {
    try {
      setLoadingWorkspaces(true);
      setError('');
      const response = await api.get('/workspaces');
      setWorkspaces(response.data.workspaces || []);
    } catch (err) {
      console.error('Error fetching workspaces:', err);
      setError(err.response?.data?.message || 'Failed to load workspaces.');
    } finally {
      setLoadingWorkspaces(false);
    }
  }, []);

  const fetchInvitations = useCallback(async () => {
    try {
      const response = await api.get('/invitations');
      setInvitations(response.data.invitations || []);
    } catch (err) {
      console.error('Error fetching invitations:', err);
    }
  }, []);

  useEffect(() => {
    fetchWorkspaces();
    fetchInvitations();
  }, [fetchWorkspaces, fetchInvitations]);

  const showNotification = (text, type = 'success') => {
    setActionMessage({ text, type });
    setTimeout(() => {
      setActionMessage({ text: '', type: '' });
    }, 4500);
  };

  const handleWorkspaceCreated = (newWorkspace) => {
    setWorkspaces((prev) => [newWorkspace, ...prev]);
    showNotification(`Workspace "${newWorkspace.name}" created successfully!`, 'success');
  };

  const handleDeleteWorkspace = async (workspaceId, workspaceName) => {
    const confirmed = window.confirm(
      `Are you sure you want to delete "${workspaceName}"? This action is permanent and will remove all members and invitations.`
    );
    if (!confirmed) return;

    try {
      setDeletingId(workspaceId);
      await api.delete(`/workspaces/${workspaceId}`);
      setWorkspaces((prev) => prev.filter((ws) => ws._id !== workspaceId));
      showNotification(`Workspace "${workspaceName}" has been deleted.`, 'success');
    } catch (err) {
      console.error('Error deleting workspace:', err);
      showNotification(
        err.response?.data?.message || 'Failed to delete workspace.',
        'error'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleAcceptInvitation = async (invitationId, workspaceName) => {
    try {
      setProcessingInvId(invitationId);
      await api.post(`/invitations/${invitationId}/accept`);
      showNotification(`Joined workspace "${workspaceName}" successfully!`, 'success');
      // Refresh both to reflect new membership and removed pending invite
      fetchInvitations();
      fetchWorkspaces();
    } catch (err) {
      console.error('Error accepting invitation:', err);
      showNotification(
        err.response?.data?.message || 'Failed to accept invitation.',
        'error'
      );
    } finally {
      setProcessingInvId(null);
    }
  };

  const handleRejectInvitation = async (invitationId) => {
    try {
      setProcessingInvId(invitationId);
      await api.post(`/invitations/${invitationId}/reject`);
      showNotification('Invitation declined.', 'info');
      fetchInvitations();
    } catch (err) {
      console.error('Error rejecting invitation:', err);
      showNotification(
        err.response?.data?.message || 'Failed to reject invitation.',
        'error'
      );
    } finally {
      setProcessingInvId(null);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full grow">
        {/* Toast / Notification Banner */}
        {actionMessage.text && (
          <div
            className={`mb-6 p-4 rounded-xl border flex items-center justify-between transition-all ${
              actionMessage.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-850'
                : actionMessage.type === 'info'
                ? 'bg-blue-50 border-blue-200 text-blue-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <div className="flex items-center space-x-2 text-sm font-medium">
              <FiCheck className="w-5 h-5 shrink-0" />
              <span>{actionMessage.text}</span>
            </div>
            <button
              onClick={() => setActionMessage({ text: '', type: '' })}
              className="text-gray-500 hover:text-gray-700 p-1"
            >
              <FiX className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Global Error Banner */}
        {error && (
          <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between text-red-700">
            <div className="flex items-center space-x-2">
              <FiAlertCircle className="w-5 h-5 shrink-0" />
              <span className="text-sm font-medium">{error}</span>
            </div>
            <button
              onClick={fetchWorkspaces}
              className="inline-flex items-center space-x-1 text-sm font-semibold text-red-800 hover:underline cursor-pointer"
            >
              <FiRefreshCw className="w-4 h-4" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Pending Invitations Section */}
        {invitations.length > 0 && (
          <section className="mb-8">
            <div className="bg-white rounded-xl shadow-xs border border-indigo-100 overflow-hidden">
              <div className="px-6 py-4 bg-indigo-50/60 border-b border-indigo-100 flex items-center justify-between">
                <div className="flex items-center space-x-2.5">
                  <div className="p-1.5 bg-indigo-600 text-white rounded-md">
                    <FiMail className="w-4 h-4" />
                  </div>
                  <h2 className="text-base font-semibold text-gray-900">
                    Workspace Invitations ({invitations.length})
                  </h2>
                </div>
                <span className="text-xs font-medium text-indigo-700 bg-indigo-100 px-2.5 py-1 rounded-full">
                  Action Required
                </span>
              </div>

              <div className="divide-y divide-gray-100">
                {invitations.map((inv) => (
                  <div
                    key={inv._id}
                    className="p-5 sm:flex sm:items-center sm:justify-between hover:bg-gray-50/50 transition"
                  >
                    <div className="mb-4 sm:mb-0">
                      <div className="flex items-center space-x-2">
                        <h3 className="font-semibold text-gray-900 text-base">
                          {inv.workspace?.name}
                        </h3>
                        <span className="inline-flex items-center text-xs text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md font-medium border border-indigo-200">
                          Role: MEMBER
                        </span>
                      </div>
                      {inv.workspace?.description && (
                        <p className="text-sm text-gray-600 mt-1 line-clamp-1">
                          {inv.workspace.description}
                        </p>
                      )}
                      <div className="flex items-center space-x-3 mt-2 text-xs text-gray-500">
                        <span className="inline-flex items-center space-x-1">
                          <FiUser className="w-3.5 h-3.5" />
                          <span>
                            Invited by <strong className="font-medium text-gray-700">{inv.inviter?.name}</strong> ({inv.inviter?.email})
                          </span>
                        </span>
                        <span>•</span>
                        <span className="inline-flex items-center space-x-1">
                          <FiClock className="w-3.5 h-3.5" />
                          <span>{new Date(inv.createdAt).toLocaleDateString()}</span>
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center space-x-2.5">
                      <button
                        onClick={() => handleAcceptInvitation(inv._id, inv.workspace?.name)}
                        disabled={processingInvId === inv._id}
                        className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white text-sm font-medium rounded-lg shadow-2xs transition cursor-pointer"
                      >
                        <FiCheck className="w-4 h-4" />
                        <span>Accept</span>
                      </button>
                      <button
                        onClick={() => handleRejectInvitation(inv._id)}
                        disabled={processingInvId === inv._id}
                        className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 bg-white hover:bg-gray-50 text-gray-700 border border-gray-300 text-sm font-medium rounded-lg shadow-2xs transition cursor-pointer"
                      >
                        <FiX className="w-4 h-4" />
                        <span>Decline</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Workspaces Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-6 gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-gray-900">Your Workspaces</h1>
            <p className="text-sm text-gray-500 mt-1">
              Select a workspace to view members or manage settings.
            </p>
          </div>
          <button
            onClick={() => setIsModalOpen(true)}
            className="inline-flex items-center justify-center space-x-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-lg shadow-xs transition cursor-pointer"
          >
            <FiPlus className="w-4 h-4" />
            <span>Create Workspace</span>
          </button>
        </div>

        {/* Loading State */}
        {loadingWorkspaces ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="bg-white rounded-xl border border-gray-200 p-6 shadow-xs animate-pulse space-y-4"
              >
                <div className="flex justify-between items-center">
                  <div className="h-5 bg-gray-200 rounded w-1/2"></div>
                  <div className="h-5 bg-gray-200 rounded w-16"></div>
                </div>
                <div className="h-4 bg-gray-100 rounded w-full"></div>
                <div className="h-4 bg-gray-100 rounded w-3/4"></div>
                <div className="h-8 bg-gray-200 rounded w-full mt-4"></div>
              </div>
            ))}
          </div>
        ) : workspaces.length === 0 ? (
          /* Empty State */
          <div className="bg-white rounded-2xl border border-dashed border-gray-300 p-12 text-center max-w-xl mx-auto my-6">
            <div className="w-16 h-16 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <FiFolder className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-1">No workspaces yet</h3>
            <p className="text-sm text-gray-500 mb-6">
              You haven't created or joined any workspaces yet. Get started by creating your first workspace!
            </p>
            <button
              onClick={() => setIsModalOpen(true)}
              className="inline-flex items-center space-x-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-lg shadow-xs transition cursor-pointer"
            >
              <FiPlus className="w-4 h-4" />
              <span>Create Your First Workspace</span>
            </button>
          </div>
        ) : (
          /* Workspace Cards Grid */
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {workspaces.map((ws) => {
              const isOwner = ws.role === 'OWNER';
              return (
                <div
                  key={ws._id}
                  className="bg-white rounded-xl border border-gray-200 shadow-xs hover:shadow-md transition flex flex-col justify-between overflow-hidden group"
                >
                  <div className="p-6">
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <h3
                        onClick={() => navigate(`/workspaces/${ws._id}`)}
                        className="text-lg font-semibold text-gray-900 group-hover:text-indigo-600 transition cursor-pointer line-clamp-1"
                        title={ws.name}
                      >
                        {ws.name}
                      </h3>
                      <span
                        className={`shrink-0 inline-flex items-center space-x-1 text-xs px-2.5 py-1 rounded-full font-medium ${
                          isOwner
                            ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        <FiShield className="w-3 h-3" />
                        <span>{ws.role}</span>
                      </span>
                    </div>

                    <p className="text-sm text-gray-500 min-h-[40px] line-clamp-2 mb-4">
                      {ws.description || 'No description provided.'}
                    </p>

                    <div className="text-xs text-gray-400 space-y-1 border-t border-gray-100 pt-3">
                      <div className="flex items-center justify-between">
                        <span>Created:</span>
                        <span className="text-gray-600">
                          {ws.createdAt ? new Date(ws.createdAt).toLocaleDateString() : 'N/A'}
                        </span>
                      </div>
                      {ws.owner && (
                        <div className="flex items-center justify-between">
                          <span>Owner:</span>
                          <span className="text-gray-600 font-medium">{ws.owner.name}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="px-6 py-3.5 bg-gray-50 border-t border-gray-100 flex items-center justify-between">
                    <button
                      onClick={() => navigate(`/workspaces/${ws._id}`)}
                      className="inline-flex items-center space-x-1.5 text-sm font-medium text-indigo-600 hover:text-indigo-800 transition cursor-pointer"
                    >
                      <span>Open Workspace</span>
                      <FiArrowRight className="w-4 h-4" />
                    </button>

                    {isOwner && (
                      <button
                        onClick={() => handleDeleteWorkspace(ws._id, ws.name)}
                        disabled={deletingId === ws._id}
                        className="text-gray-400 hover:text-red-600 p-1.5 rounded-lg transition cursor-pointer"
                        title="Delete workspace"
                      >
                        <FiTrash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Modal for creating a workspace */}
      <CreateWorkspaceModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onCreated={handleWorkspaceCreated}
      />
    </div>
  );
};

export default Dashboard;
