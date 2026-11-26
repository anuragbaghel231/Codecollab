import React from 'react';
import { FiEye, FiEdit3, FiTrash2 } from 'react-icons/fi';

/**
 * PresenceList Component (Phase 7)
 * Displays all workspace members alongside their real-time presence,
 * online/offline status, active file, viewing/editing mode, and typing activity.
 */
const PresenceList = ({
  members = [],
  currentUser,
  isOwner,
  removingUserId,
  onRemoveMember,
  presenceUsers = {},
}) => {
  return (
    <div className="divide-y divide-gray-100">
      {members.map((member) => {
        const isMemberOwner = member.role === 'OWNER';
        const isSelf = member.user._id === currentUser?._id;
        const presence = presenceUsers[member.user._id] || {};
        const isOnline = !!presence.isOnline;
        const activeFile = presence.activeFile;
        const isTyping = !!presence.isTyping;

        return (
          <div
            key={member.memberId || member.user._id}
            className="p-5 flex items-center justify-between hover:bg-gray-50/50 transition"
          >
            <div className="flex items-center space-x-3.5">
              {/* Avatar with live presence indicator */}
              <div className="relative">
                <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-700 font-semibold flex items-center justify-center text-sm">
                  {member.user.name?.charAt(0).toUpperCase()}
                </div>
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${
                    isOnline ? 'bg-emerald-500' : 'bg-gray-300'
                  }`}
                  title={isOnline ? 'Online' : 'Offline'}
                />
              </div>

              <div>
                <div className="flex items-center space-x-2">
                  <span className="font-medium text-gray-900 text-sm">
                    {member.user.name}
                  </span>
                  {isSelf && (
                    <span className="text-[10px] bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded-sm font-medium">
                      You
                    </span>
                  )}
                </div>

                {/* Presence & Active File Status */}
                <div className="flex items-center space-x-1.5 text-xs mt-0.5">
                  {isOnline ? (
                    <>
                      <span className="text-emerald-600 font-medium">Online</span>
                      {isTyping ? (
                        <>
                          <span className="text-gray-300">•</span>
                          <span className="inline-flex items-center space-x-1 text-indigo-600 font-medium animate-pulse">
                            <FiEdit3 className="w-3 h-3" />
                            <span>
                              Typing{activeFile?.fileName ? ` in ${activeFile.fileName}` : ''}...
                            </span>
                          </span>
                        </>
                      ) : activeFile?.fileName ? (
                        <>
                          <span className="text-gray-300">•</span>
                          {activeFile.status === 'EDITING' ? (
                            <span className="inline-flex items-center space-x-1 text-indigo-600">
                              <FiEdit3 className="w-3 h-3" />
                              <span>Editing {activeFile.fileName}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center space-x-1 text-blue-600">
                              <FiEye className="w-3 h-3" />
                              <span>Viewing {activeFile.fileName}</span>
                            </span>
                          )}
                        </>
                      ) : null}
                    </>
                  ) : (
                    <span className="text-gray-400">Offline</span>
                  )}
                  <span className="text-gray-300">•</span>
                  <span className="text-gray-400 truncate max-w-[180px]">{member.user.email}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center space-x-3">
              <span
                className={`text-xs px-2.5 py-1 rounded-full font-medium ${
                  isMemberOwner
                    ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                    : 'bg-gray-100 text-gray-700'
                }`}
              >
                {member.role}
              </span>

              {/* Remove Member Button (Owner only, cannot remove self/owner) */}
              {isOwner && !isMemberOwner && onRemoveMember && (
                <button
                  onClick={() => onRemoveMember(member.user._id, member.user.name)}
                  disabled={removingUserId === member.user._id}
                  className="text-gray-400 hover:text-red-600 p-1.5 rounded-lg transition cursor-pointer"
                  title={`Remove ${member.user.name}`}
                >
                  <FiTrash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default PresenceList;
