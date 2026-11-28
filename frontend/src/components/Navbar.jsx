import React, { useContext } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { FiCode, FiLogOut, FiUser, FiWifi, FiWifiOff } from 'react-icons/fi';

const Navbar = () => {
  const { user, logout } = useContext(AuthContext);
  const { isConnected, connectionStatus } = useSocket();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <nav className="bg-white shadow-2xs border-b border-gray-200 sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between h-16 items-center">
          {/* Logo / Brand */}
          <div className="flex items-center space-x-3">
            <Link
              to="/dashboard"
              className="flex items-center space-x-2 text-indigo-600 hover:text-indigo-700 transition focus:outline-none focus:ring-2 focus:ring-indigo-500 rounded-lg p-1"
              aria-label="CodeCollab Dashboard"
            >
              <div className="p-2 bg-indigo-50 rounded-lg border border-indigo-100">
                <FiCode className="w-5 h-5 text-indigo-600" />
              </div>
              <span className="text-xl font-bold tracking-tight text-gray-900">
                Code<span className="text-indigo-600">Collab</span>
              </span>
            </Link>
          </div>

          {/* Right Navigation & Status */}
          <div className="flex items-center space-x-3 sm:space-x-4">
            {/* Live Real-Time Socket Status Badge */}
            {user && (
              <div
                className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                  isConnected
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : connectionStatus === 'connecting'
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : 'bg-gray-100 text-gray-600 border-gray-200'
                }`}
                title={
                  isConnected
                    ? 'Real-time WebSocket connected'
                    : connectionStatus === 'connecting'
                    ? 'Connecting to real-time service...'
                    : 'Real-time service disconnected'
                }
                role="status"
                aria-live="polite"
              >
                {isConnected ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                    <FiWifi className="w-3.5 h-3.5 hidden sm:inline" />
                    <span>Live</span>
                  </>
                ) : connectionStatus === 'connecting' ? (
                  <>
                    <svg className="animate-spin h-3 w-3 text-amber-600" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                    </svg>
                    <span className="hidden sm:inline">Connecting</span>
                  </>
                ) : (
                  <>
                    <FiWifiOff className="w-3.5 h-3.5 text-gray-400" />
                    <span className="hidden sm:inline">Offline</span>
                  </>
                )}
              </div>
            )}

            {/* User Profile Pill */}
            {user && (
              <div className="hidden sm:flex items-center space-x-2 text-sm text-gray-700 bg-gray-50 py-1.5 px-3 rounded-full border border-gray-200">
                <FiUser className="w-4 h-4 text-gray-500" />
                <span className="font-medium text-gray-800 truncate max-w-[140px]">{user?.name}</span>
                <span className="text-xs text-gray-400 truncate max-w-[180px]">({user?.email})</span>
              </div>
            )}

            {/* Logout Button */}
            {user && (
              <button
                onClick={handleLogout}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 hover:text-red-600 hover:border-red-200 transition shadow-2xs cursor-pointer focus:outline-none focus:ring-2 focus:ring-red-500"
                title="Sign out of your account"
                aria-label="Sign out"
              >
                <FiLogOut className="w-4 h-4" />
                <span className="hidden xs:inline">Logout</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
};

export default Navbar;
