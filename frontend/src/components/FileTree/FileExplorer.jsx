import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  FiFolder,
  FiFolderPlus,
  FiFile,
  FiFilePlus,
  FiFileText,
  FiCode,
  FiChevronRight,
  FiChevronDown,
  FiPlus,
  FiTrash2,
  FiEdit2,
  FiRefreshCw,
  FiAlertCircle,
  FiX,
  FiMinimize2,
} from 'react-icons/fi';
import fileService from '../../services/fileService';

// File extension to icon helper
const getFileIcon = (fileName) => {
  if (!fileName) return <FiFile className="w-4 h-4 text-gray-400" />;
  const ext = fileName.split('.').pop().toLowerCase();
  switch (ext) {
    case 'js':
    case 'jsx':
    case 'ts':
    case 'tsx':
      return <FiCode className="w-4 h-4 text-amber-500" />;
    case 'html':
    case 'htm':
      return <FiCode className="w-4 h-4 text-orange-500" />;
    case 'css':
    case 'scss':
      return <FiCode className="w-4 h-4 text-sky-500" />;
    case 'json':
      return <FiCode className="w-4 h-4 text-emerald-500" />;
    case 'md':
      return <FiFileText className="w-4 h-4 text-indigo-500" />;
    default:
      return <FiFile className="w-4 h-4 text-gray-400" />;
  }
};

const FileExplorer = ({
  workspaceId,
  selectedFileId,
  onSelectFile,
  onFileDeleted,
  onFileRenamed,
}) => {
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedFolders, setExpandedFolders] = useState(new Set());

  // Modal States
  const [createModal, setCreateModal] = useState({
    isOpen: false,
    type: 'FILE', // 'FILE' | 'FOLDER'
    parentId: null,
    name: '',
    content: '',
    error: '',
    submitting: false,
  });

  const [renameModal, setRenameModal] = useState({
    isOpen: false,
    item: null,
    newName: '',
    error: '',
    submitting: false,
  });

  const [deleteModal, setDeleteModal] = useState({
    isOpen: false,
    item: null,
    error: '',
    submitting: false,
  });

  // Load files from backend
  const loadFiles = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const data = await fileService.getWorkspaceFiles(workspaceId);
      setFiles(data);

      // Auto-expand root folders if not already expanded
      setExpandedFolders((prev) => {
        const next = new Set(prev);
        data.forEach((item) => {
          if (item.type === 'FOLDER' && !item.parentId) {
            next.add(item._id);
          }
        });
        return next;
      });
    } catch (err) {
      console.error('Error fetching workspace files:', err);
      setError(err.response?.data?.message || 'Failed to load files');
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (workspaceId) {
      loadFiles();
    }
  }, [workspaceId, loadFiles]);

  // Toggle folder expansion
  const toggleFolder = (folderId, e) => {
    e?.stopPropagation();
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  };

  // Collapse all folders
  const handleCollapseAll = () => {
    setExpandedFolders(new Set());
  };

  // Build a lookup map of folder paths for dropdowns
  const folderPathMap = useMemo(() => {
    const map = new Map();
    const folderList = files.filter((f) => f.type === 'FOLDER');

    const getPath = (folder) => {
      if (map.has(folder._id)) return map.get(folder._id);
      if (!folder.parentId) {
        map.set(folder._id, `/${folder.name}`);
        return `/${folder.name}`;
      }
      const parent = folderList.find((f) => f._id === folder.parentId);
      const parentPath = parent ? getPath(parent) : '';
      const fullPath = `${parentPath}/${folder.name}`;
      map.set(folder._id, fullPath);
      return fullPath;
    };

    folderList.forEach((folder) => getPath(folder));
    return map;
  }, [files]);

  // Handle open create modal
  const openCreateModal = (type = 'FILE', parentId = null) => {
    setCreateModal({
      isOpen: true,
      type,
      parentId,
      name: '',
      content: '',
      error: '',
      submitting: false,
    });
  };

  // Submit Create
  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    const trimmed = createModal.name.trim();

    if (!trimmed) {
      setCreateModal((prev) => ({ ...prev, error: 'Name cannot be empty' }));
      return;
    }
    if (trimmed.includes('/') || trimmed.includes('\\')) {
      setCreateModal((prev) => ({
        ...prev,
        error: 'Name cannot contain path separators ("/" or "\\")',
      }));
      return;
    }

    try {
      setCreateModal((prev) => ({ ...prev, submitting: true, error: '' }));

      const newFile = await fileService.createFileOrFolder(workspaceId, {
        name: trimmed,
        type: createModal.type,
        parentId: createModal.parentId || null,
        content: createModal.type === 'FILE' ? createModal.content : undefined,
      });

      // Expand parent folder so newly created item is visible
      if (createModal.parentId) {
        setExpandedFolders((prev) => new Set(prev).add(createModal.parentId));
      }

      setFiles((prev) => [...prev, newFile]);
      setCreateModal({
        isOpen: false,
        type: 'FILE',
        parentId: null,
        name: '',
        content: '',
        error: '',
        submitting: false,
      });

      // If file created, auto-select it
      if (newFile.type === 'FILE' && onSelectFile) {
        onSelectFile(newFile);
      }
    } catch (err) {
      console.error('Error creating item:', err);
      setCreateModal((prev) => ({
        ...prev,
        submitting: false,
        error: err.response?.data?.message || 'Failed to create item',
      }));
    }
  };

  // Handle open rename modal
  const openRenameModal = (item, e) => {
    e?.stopPropagation();
    setRenameModal({
      isOpen: true,
      item,
      newName: item.name,
      error: '',
      submitting: false,
    });
  };

  // Submit Rename
  const handleRenameSubmit = async (e) => {
    e.preventDefault();
    const trimmed = renameModal.newName.trim();

    if (!trimmed) {
      setRenameModal((prev) => ({ ...prev, error: 'Name cannot be empty' }));
      return;
    }
    if (trimmed.includes('/') || trimmed.includes('\\')) {
      setRenameModal((prev) => ({
        ...prev,
        error: 'Name cannot contain path separators ("/" or "\\")',
      }));
      return;
    }
    if (trimmed === renameModal.item.name) {
      setRenameModal((prev) => ({ ...prev, isOpen: false }));
      return;
    }

    try {
      setRenameModal((prev) => ({ ...prev, submitting: true, error: '' }));

      const updated = await fileService.updateFile(renameModal.item._id, {
        name: trimmed,
      });

      setFiles((prev) =>
        prev.map((f) => (f._id === updated._id ? { ...f, name: updated.name } : f))
      );

      if (onFileRenamed) {
        onFileRenamed(updated);
      }

      setRenameModal({
        isOpen: false,
        item: null,
        newName: '',
        error: '',
        submitting: false,
      });
    } catch (err) {
      console.error('Error renaming item:', err);
      setRenameModal((prev) => ({
        ...prev,
        submitting: false,
        error: err.response?.data?.message || 'Failed to rename item',
      }));
    }
  };

  // Handle open delete modal
  const openDeleteModal = (item, e) => {
    e?.stopPropagation();
    setDeleteModal({
      isOpen: true,
      item,
      error: '',
      submitting: false,
    });
  };

  // Submit Delete
  const handleDeleteSubmit = async () => {
    const item = deleteModal.item;
    if (!item) return;

    try {
      setDeleteModal((prev) => ({ ...prev, submitting: true, error: '' }));

      await fileService.deleteFile(item._id);

      // Remove item and descendants from local state
      // (If folder, all children are deleted)
      const findDescendantIds = (rootId) => {
        const ids = new Set([rootId]);
        let added = true;
        while (added) {
          added = false;
          files.forEach((f) => {
            if (f.parentId && ids.has(f.parentId) && !ids.has(f._id)) {
              ids.add(f._id);
              added = true;
            }
          });
        }
        return ids;
      };

      const idsToRemove = item.type === 'FOLDER' ? findDescendantIds(item._id) : new Set([item._id]);

      setFiles((prev) => prev.filter((f) => !idsToRemove.has(f._id)));

      if (onFileDeleted) {
        onFileDeleted(item._id, idsToRemove);
      }

      setDeleteModal({
        isOpen: false,
        item: null,
        error: '',
        submitting: false,
      });
    } catch (err) {
      console.error('Error deleting item:', err);
      setDeleteModal((prev) => ({
        ...prev,
        submitting: false,
        error: err.response?.data?.message || 'Failed to delete item',
      }));
    }
  };

  // Recursive Tree Node Renderer
  const renderTreeNodes = (parentId = null, depth = 0) => {
    // Get items for current parent
    const items = files.filter((f) => (parentId ? f.parentId === parentId : !f.parentId));

    if (items.length === 0) return null;

    // Sort: Folders first, then files alphabetically
    const sorted = [...items].sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'FOLDER' ? -1 : 1;
      }
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

    return sorted.map((item) => {
      const isFolder = item.type === 'FOLDER';
      const isExpanded = expandedFolders.has(item._id);
      const isSelected = selectedFileId === item._id;

      return (
        <div key={item._id} className="select-none text-xs">
          {/* Item Row */}
          <div
            onClick={() => {
              if (isFolder) {
                toggleFolder(item._id);
              } else if (onSelectFile) {
                onSelectFile(item);
              }
            }}
            style={{ paddingLeft: `${depth * 14 + 10}px` }}
            className={`group flex items-center justify-between py-1.5 pr-2 rounded-md cursor-pointer transition-colors ${
              isSelected
                ? 'bg-indigo-50 text-indigo-700 font-medium'
                : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'
            }`}
            title={item.name}
          >
            <div className="flex items-center space-x-1.5 min-w-0">
              {/* Folder Chevron / Indent icon */}
              {isFolder ? (
                <button
                  type="button"
                  onClick={(e) => toggleFolder(item._id, e)}
                  className="p-0.5 text-gray-400 hover:text-gray-600 focus:outline-hidden"
                >
                  {isExpanded ? (
                    <FiChevronDown className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <FiChevronRight className="w-3.5 h-3.5 shrink-0" />
                  )}
                </button>
              ) : (
                <span className="w-3.5" />
              )}

              {/* Type Icon */}
              {isFolder ? (
                <FiFolder
                  className={`w-4 h-4 shrink-0 ${
                    isExpanded ? 'text-amber-600 fill-amber-100' : 'text-amber-500'
                  }`}
                />
              ) : (
                getFileIcon(item.name)
              )}

              {/* Name */}
              <span className="truncate">{item.name}</span>
            </div>

            {/* Hover Context Actions */}
            <div className="hidden group-hover:flex items-center space-x-1 shrink-0 ml-2">
              {/* Folder Quick Add Buttons */}
              {isFolder && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openCreateModal('FILE', item._id);
                    }}
                    className="p-1 hover:text-indigo-600 hover:bg-white rounded-sm text-gray-400 transition"
                    title={`New file in ${item.name}`}
                  >
                    <FiFilePlus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openCreateModal('FOLDER', item._id);
                    }}
                    className="p-1 hover:text-indigo-600 hover:bg-white rounded-sm text-gray-400 transition"
                    title={`New subfolder in ${item.name}`}
                  >
                    <FiFolderPlus className="w-3 h-3" />
                  </button>
                </>
              )}

              {/* Rename Button */}
              <button
                type="button"
                onClick={(e) => openRenameModal(item, e)}
                className="p-1 hover:text-indigo-600 hover:bg-white rounded-sm text-gray-400 transition"
                title={`Rename ${item.name}`}
              >
                <FiEdit2 className="w-3 h-3" />
              </button>

              {/* Delete Button */}
              <button
                type="button"
                onClick={(e) => openDeleteModal(item, e)}
                className="p-1 hover:text-red-600 hover:bg-white rounded-sm text-gray-400 transition"
                title={`Delete ${item.name}`}
              >
                <FiTrash2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Child Items if expanded folder */}
          {isFolder && isExpanded && renderTreeNodes(item._id, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div className="w-full flex flex-col bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden h-full min-h-[380px] max-h-[680px]">
      {/* File Explorer Header & Toolbar */}
      <div className="px-3 py-2.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
          Files
        </span>

        {/* Action Buttons */}
        <div className="flex items-center space-x-1">
          <button
            onClick={() => openCreateModal('FILE', null)}
            className="p-1.5 text-gray-600 hover:text-indigo-600 hover:bg-gray-200/60 rounded-md transition cursor-pointer"
            title="New File in Root"
          >
            <FiFilePlus className="w-4 h-4" />
          </button>
          <button
            onClick={() => openCreateModal('FOLDER', null)}
            className="p-1.5 text-gray-600 hover:text-indigo-600 hover:bg-gray-200/60 rounded-md transition cursor-pointer"
            title="New Folder in Root"
          >
            <FiFolderPlus className="w-4 h-4" />
          </button>
          <button
            onClick={handleCollapseAll}
            className="p-1.5 text-gray-600 hover:text-gray-900 hover:bg-gray-200/60 rounded-md transition cursor-pointer"
            title="Collapse All Folders"
          >
            <FiMinimize2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={loadFiles}
            disabled={loading}
            className="p-1.5 text-gray-600 hover:text-indigo-600 hover:bg-gray-200/60 rounded-md transition cursor-pointer disabled:opacity-50"
            title="Refresh Files"
          >
            <FiRefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="p-3 bg-red-50 border-b border-red-200 text-xs text-red-700 flex items-start space-x-2">
          <FiAlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p>{error}</p>
            <button
              onClick={loadFiles}
              className="mt-1 font-semibold underline hover:text-red-900"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* File Tree List / Empty State */}
      <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {loading && files.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center text-gray-400 space-y-2">
            <svg className="animate-spin h-5 w-5 text-indigo-600" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
            </svg>
            <span className="text-xs">Loading tree...</span>
          </div>
        ) : files.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <div className="w-10 h-10 mx-auto mb-2 text-gray-300 bg-gray-50 rounded-full flex items-center justify-center">
              <FiFolder className="w-5 h-5" />
            </div>
            <h4 className="text-xs font-semibold text-gray-700 mb-1">No Files Yet</h4>
            <p className="text-[11px] text-gray-500 mb-4 leading-normal">
              Get started by creating your first file or folder in this workspace.
            </p>
            <div className="flex flex-col space-y-2">
              <button
                onClick={() => openCreateModal('FILE', null)}
                className="w-full py-1.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-medium transition cursor-pointer flex items-center justify-center space-x-1.5"
              >
                <FiPlus className="w-3.5 h-3.5" />
                <span>Create File</span>
              </button>
              <button
                onClick={() => openCreateModal('FOLDER', null)}
                className="w-full py-1.5 px-3 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg text-xs font-medium transition cursor-pointer flex items-center justify-center space-x-1.5"
              >
                <FiFolderPlus className="w-3.5 h-3.5" />
                <span>Create Folder</span>
              </button>
            </div>
          </div>
        ) : (
          renderTreeNodes(null, 0)
        )}
      </div>

      {/* Explorer Footer Status */}
      <div className="px-3 py-2 bg-gray-50 border-t border-gray-200 text-[11px] text-gray-500 flex items-center justify-between">
        <span>{files.length} {files.length === 1 ? 'item' : 'items'} total</span>
        <button
          onClick={() => openCreateModal('FILE', null)}
          className="text-indigo-600 hover:text-indigo-700 font-medium cursor-pointer"
        >
          + New File
        </button>
      </div>

      {/* ================= CREATE MODAL ================= */}
      {createModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-xl shadow-xl border border-gray-200 max-w-md w-full p-6 animate-in fade-in zoom-in duration-150">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-gray-900 flex items-center space-x-2">
                {createModal.type === 'FILE' ? (
                  <FiFilePlus className="w-5 h-5 text-indigo-600" />
                ) : (
                  <FiFolderPlus className="w-5 h-5 text-amber-500" />
                )}
                <span>New {createModal.type === 'FILE' ? 'File' : 'Folder'}</span>
              </h3>
              <button
                onClick={() => setCreateModal((prev) => ({ ...prev, isOpen: false }))}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-md"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>

            {createModal.error && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start space-x-2">
                <FiAlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{createModal.error}</span>
              </div>
            )}

            <form onSubmit={handleCreateSubmit} className="space-y-4">
              {/* Type Switcher */}
              <div className="flex bg-gray-100 p-1 rounded-lg">
                <button
                  type="button"
                  onClick={() => setCreateModal((prev) => ({ ...prev, type: 'FILE' }))}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition ${
                    createModal.type === 'FILE'
                      ? 'bg-white text-gray-900 shadow-xs'
                      : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  File
                </button>
                <button
                  type="button"
                  onClick={() => setCreateModal((prev) => ({ ...prev, type: 'FOLDER' }))}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition ${
                    createModal.type === 'FOLDER'
                      ? 'bg-white text-gray-900 shadow-xs'
                      : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  Folder
                </button>
              </div>

              {/* Name Input */}
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  {createModal.type === 'FILE' ? 'File Name' : 'Folder Name'}
                </label>
                <input
                  type="text"
                  value={createModal.name}
                  onChange={(e) =>
                    setCreateModal((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder={createModal.type === 'FILE' ? 'e.g. index.js' : 'e.g. components'}
                  autoFocus
                  required
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-hidden transition"
                />
              </div>

              {/* Parent Folder Dropdown */}
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Location (Parent Folder)
                </label>
                <select
                  value={createModal.parentId || ''}
                  onChange={(e) =>
                    setCreateModal((prev) => ({
                      ...prev,
                      parentId: e.target.value || null,
                    }))
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-hidden bg-white transition"
                >
                  <option value="">/ (Root level)</option>
                  {files
                    .filter((f) => f.type === 'FOLDER')
                    .map((folder) => (
                      <option key={folder._id} value={folder._id}>
                        {folderPathMap.get(folder._id) || `/${folder.name}`}
                      </option>
                    ))}
                </select>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateModal((prev) => ({ ...prev, isOpen: false }))}
                  disabled={createModal.submitting}
                  className="px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100 rounded-lg transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createModal.submitting}
                  className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg shadow-2xs transition flex items-center space-x-1.5"
                >
                  {createModal.submitting && (
                    <svg className="animate-spin h-3.5 w-3.5 text-white" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                  )}
                  <span>Create {createModal.type === 'FILE' ? 'File' : 'Folder'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= RENAME MODAL ================= */}
      {renameModal.isOpen && renameModal.item && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-xl shadow-xl border border-gray-200 max-w-sm w-full p-6 animate-in fade-in zoom-in duration-150">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-gray-900 flex items-center space-x-2">
                <FiEdit2 className="w-4 h-4 text-indigo-600" />
                <span>Rename {renameModal.item.type === 'FOLDER' ? 'Folder' : 'File'}</span>
              </h3>
              <button
                onClick={() => setRenameModal((prev) => ({ ...prev, isOpen: false }))}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-md"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>

            {renameModal.error && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start space-x-2">
                <FiAlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{renameModal.error}</span>
              </div>
            )}

            <form onSubmit={handleRenameSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  New Name
                </label>
                <input
                  type="text"
                  value={renameModal.newName}
                  onChange={(e) =>
                    setRenameModal((prev) => ({ ...prev, newName: e.target.value }))
                  }
                  autoFocus
                  required
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-hidden transition"
                />
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRenameModal((prev) => ({ ...prev, isOpen: false }))}
                  disabled={renameModal.submitting}
                  className="px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100 rounded-lg transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={renameModal.submitting}
                  className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg shadow-2xs transition flex items-center space-x-1.5"
                >
                  {renameModal.submitting && (
                    <svg className="animate-spin h-3.5 w-3.5 text-white" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                  )}
                  <span>Save</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= DELETE MODAL ================= */}
      {deleteModal.isOpen && deleteModal.item && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-xl shadow-xl border border-gray-200 max-w-sm w-full p-6 animate-in fade-in zoom-in duration-150">
            <div className="flex items-center space-x-3 mb-3 text-red-600">
              <div className="p-2 bg-red-50 rounded-lg">
                <FiTrash2 className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-gray-900">
                Delete {deleteModal.item.type === 'FOLDER' ? 'Folder' : 'File'}?
              </h3>
            </div>

            {deleteModal.error && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start space-x-2">
                <FiAlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{deleteModal.error}</span>
              </div>
            )}

            <p className="text-xs text-gray-600 mb-4 leading-relaxed">
              Are you sure you want to delete <strong className="text-gray-900 font-semibold">{deleteModal.item.name}</strong>?
              {deleteModal.item.type === 'FOLDER' && (
                <span className="block mt-2 font-medium text-red-600">
                  ⚠️ This folder will be permanently deleted along with all files and nested subfolders inside it.
                </span>
              )}
            </p>

            <div className="flex items-center justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteModal((prev) => ({ ...prev, isOpen: false }))}
                disabled={deleteModal.submitting}
                className="px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100 rounded-lg transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteSubmit}
                disabled={deleteModal.submitting}
                className="px-4 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg shadow-2xs transition flex items-center space-x-1.5 cursor-pointer"
              >
                {deleteModal.submitting && (
                  <svg className="animate-spin h-3.5 w-3.5 text-white" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                  </svg>
                )}
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default FileExplorer;
