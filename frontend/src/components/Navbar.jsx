import React, { useContext } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import { FiCode, FiLogOut, FiUser } from 'react-icons/fi';

const Navbar = () => {
  const { user, logout } = useContext(AuthContext);
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <nav className="bg-white shadow-xs border-b border-gray-200 sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between h-16 items-center">
          <div className="flex items-center space-x-3">
            <Link to="/dashboard" className="flex items-center space-x-2 text-indigo-600 hover:text-indigo-700 transition">
              <div className="p-2 bg-indigo-50 rounded-lg">
                <FiCode className="w-5 h-5 text-indigo-600" />
              </div>
              <span className="text-xl font-bold tracking-tight text-gray-900">Code<span className="text-indigo-600">Collab</span></span>
            </Link>
          </div>

          <div className="flex items-center space-x-4">
            <div className="hidden sm:flex items-center space-x-2 text-sm text-gray-700 bg-gray-50 py-1.5 px-3 rounded-full border border-gray-200">
              <FiUser className="w-4 h-4 text-gray-500" />
              <span className="font-medium text-gray-800">{user?.name}</span>
              <span className="text-xs text-gray-400">({user?.email})</span>
            </div>
            <button
              onClick={handleLogout}
              className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 hover:text-red-600 transition shadow-2xs cursor-pointer"
              title="Sign out of your account"
            >
              <FiLogOut className="w-4 h-4" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </div>
    </nav>
  );
};

export default Navbar;
