import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { db, auth } from '../lib/firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { motion } from 'motion/react';
import { ArrowLeft, User, Camera, Moon, Sun, Bell, Shield, LogOut, Users, PlusCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { handleFirestoreError, OperationType } from '../lib/firestoreErrorHandler';

export default function SettingsPage() {
  const { profile, user } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState(profile?.username || '');
  const [profilePic, setProfilePic] = useState(profile?.profilePicture || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [showOnlineStatus, setShowOnlineStatus] = useState(profile?.showOnlineStatus ?? true);
  const [isDarkMode, setIsDarkMode] = useState(document.documentElement.classList.contains('dark'));
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (profile) {
      setUsername(profile.username);
      setProfilePic(profile.profilePicture || '');
      setBio(profile.bio || '');
      setShowOnlineStatus(profile.showOnlineStatus ?? true);
    }
  }, [profile]);

  const toggleDarkMode = () => {
    const next = !isDarkMode;
    setIsDarkMode(next);
    if (next) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setLoading(true);
    setMessage('');

    try {
      await updateDoc(doc(db, 'users', user.uid), {
        username,
        usernameLower: username.toLowerCase(),
        profilePicture: profilePic,
        bio,
        showOnlineStatus
      });
      setMessage('Settings updated successfully!');
    } catch (err: any) {
      console.error("Settings update failed", err);
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
      setMessage(`Error: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-white dark:bg-brand-deep p-4 md:p-8 font-sans transition-colors duration-300 text-gray-900 dark:text-slate-200">
      <div className="max-w-2xl mx-auto">
        <header className="flex items-center gap-4 mb-8">
          <button onClick={() => navigate('/')} className="p-2 hover:bg-gray-200 dark:hover:bg-slate-700/50 rounded-full transition-all text-slate-500">
            <ArrowLeft size={24} />
          </button>
          <h1 className="text-2xl font-bold dark:text-white tracking-tight">Settings</h1>
        </header>

        <div className="space-y-6">
          {/* Profile Section */}
          <section className="bg-white dark:bg-brand-surface rounded-2xl p-8 shadow-xl border border-gray-100 dark:border-slate-700/50">
            <h2 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-8 flex items-center gap-2">
              <User size={14} className="text-blue-500" /> Identity Profile
            </h2>
            <form onSubmit={handleUpdate} className="space-y-6">
              <div className="flex flex-col items-center mb-8">
                <div className="relative group">
                  <div className="w-28 h-28 rounded-2xl bg-slate-100 dark:bg-brand-deep flex items-center justify-center overflow-hidden border-4 border-white dark:border-slate-800 shadow-2xl transition-transform group-hover:scale-105 duration-300">
                    {profilePic ? (
                      <img src={profilePic} alt="Profile" className="w-full h-full object-cover" />
                    ) : (
                      <User size={48} className="text-slate-500" />
                    )}
                  </div>
                  <label className="absolute -bottom-2 -right-2 p-2.5 bg-blue-600 text-white rounded-xl cursor-pointer shadow-xl hover:bg-blue-500 transition-all border-2 border-white dark:border-slate-800">
                    <Camera size={18} />
                    <input 
                      type="text" 
                      className="hidden" 
                      onChange={(e) => setProfilePic(e.target.value)} 
                    />
                  </label>
                </div>
                <p className="text-[10px] text-slate-500 mt-4 uppercase font-bold tracking-tighter">Avatar Configuration</p>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-tight px-1">Display Username</label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full px-4 py-3 bg-gray-50 dark:bg-brand-deep rounded-xl outline-none border border-transparent dark:border-slate-700/30 focus:ring-2 focus:ring-blue-500/50 dark:text-white transition-all"
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-tight px-1">Biography</label>
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Tell us about yourself..."
                  rows={3}
                  className="w-full px-4 py-3 bg-gray-50 dark:bg-brand-deep rounded-xl outline-none border border-transparent dark:border-slate-700/30 focus:ring-2 focus:ring-blue-500/50 dark:text-white transition-all placeholder-slate-600 resize-none"
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-tight px-1">Visual Asset URL</label>
                <input
                  type="text"
                  value={profilePic}
                  onChange={(e) => setProfilePic(e.target.value)}
                  placeholder="https://images.unsplash.com/..."
                  className="w-full px-4 py-3 bg-gray-50 dark:bg-brand-deep rounded-xl outline-none border border-transparent dark:border-slate-700/30 focus:ring-2 focus:ring-blue-500/50 dark:text-white transition-all placeholder-slate-600"
                />
              </div>

              {message && (
                <p className={`text-sm p-4 rounded-xl font-medium ${message.includes('Error') ? 'bg-red-500/10 text-red-500 border border-red-500/20' : 'bg-green-500/10 text-green-500 border border-green-500/20'}`}>
                  {message}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-4 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl shadow-lg shadow-blue-600/20 disabled:opacity-50 transition-all uppercase tracking-widest text-xs"
              >
                {loading ? 'Processing...' : 'Synchronize Profile'}
              </button>
            </form>
          </section>

          {/* Networking Section */}
          <section className="bg-white dark:bg-brand-surface rounded-2xl p-8 shadow-xl border border-gray-100 dark:border-slate-700/50">
            <h2 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-8 flex items-center gap-2">
              <Users size={14} className="text-green-500" /> Networking cluster
            </h2>
            <div className="space-y-4">
              <button 
                onClick={() => navigate('/?action=create-community')}
                className="w-full flex items-center justify-between p-4 bg-green-600/5 hover:bg-green-600/10 rounded-xl transition-all group border border-green-500/10"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-green-600 text-white rounded-lg">
                    <PlusCircle size={18} />
                  </div>
                  <div>
                    <span className="text-sm font-bold dark:text-white block">Create Public Community</span>
                    <span className="text-[10px] text-slate-500 uppercase font-bold tracking-tighter">Open for everyone to find</span>
                  </div>
                </div>
                <Users size={16} className="text-green-500 group-hover:translate-x-2 transition-transform" />
              </button>

              <button 
                onClick={() => navigate('/?action=create-group')}
                className="w-full flex items-center justify-between p-4 bg-blue-600/5 hover:bg-blue-600/10 rounded-xl transition-all group border border-blue-500/10"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-blue-600 text-white rounded-lg">
                    <Users size={18} />
                  </div>
                  <div>
                    <span className="text-sm font-bold dark:text-white block">Create Private Group</span>
                    <span className="text-[10px] text-slate-500 uppercase font-bold tracking-tighter">Invite only via secure link</span>
                  </div>
                </div>
                <Users size={16} className="text-blue-500 group-hover:translate-x-2 transition-transform" />
              </button>
            </div>
          </section>

          {/* Privacy Section */}
          <section className="bg-white dark:bg-brand-surface rounded-2xl p-8 shadow-xl border border-gray-100 dark:border-slate-700/50">
            <h2 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-8">Privacy cluster</h2>
            <div className="space-y-6">
              <div className="flex items-center justify-between group">
                <div className="flex items-center gap-4">
                  <div className="p-2.5 bg-slate-100 dark:bg-brand-deep rounded-xl dark:text-blue-500 border dark:border-slate-700/50 transition-all group-hover:scale-110">
                    <Shield size={22} />
                  </div>
                  <div>
                    <p className="text-sm font-bold dark:text-white">Online status transparency</p>
                    <p className="text-[10px] text-slate-500 uppercase font-bold tracking-tighter">Show when you are active or last seen</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowOnlineStatus(!showOnlineStatus)}
                  className={`w-11 h-5 rounded-full transition-all relative ${showOnlineStatus ? 'bg-blue-600 shadow-lg shadow-blue-600/30' : 'bg-slate-300'}`}
                >
                  <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-md transition-transform ${showOnlineStatus ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </div>
            </div>
          </section>

          {/* Preferences Section */}
          <section className="bg-white dark:bg-brand-surface rounded-2xl p-8 shadow-xl border border-gray-100 dark:border-slate-700/50">
            <h2 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-8">System interface</h2>
            <div className="space-y-6">
              <div className="flex items-center justify-between group">
                <div className="flex items-center gap-4">
                  <div className="p-2.5 bg-slate-100 dark:bg-brand-deep rounded-xl dark:text-blue-500 border dark:border-slate-700/50 transition-all group-hover:scale-110">
                    {isDarkMode ? <Moon size={22} /> : <Sun size={22} />}
                  </div>
                  <div>
                    <p className="text-sm font-bold dark:text-white">Professional Mode</p>
                    <p className="text-[10px] text-slate-500 uppercase font-bold tracking-tighter">Dark appearance toggle</p>
                  </div>
                </div>
                <button
                  onClick={toggleDarkMode}
                  className={`w-11 h-5 rounded-full transition-all relative ${isDarkMode ? 'bg-blue-600 shadow-lg shadow-blue-600/30' : 'bg-slate-300'}`}
                >
                  <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-md transition-transform ${isDarkMode ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </div>

              <div className="flex items-center justify-between group">
                <div className="flex items-center gap-4">
                  <div className="p-2.5 bg-slate-100 dark:bg-brand-deep rounded-xl dark:text-green-500 border dark:border-slate-700/50 transition-all group-hover:scale-110">
                    <Bell size={22} />
                  </div>
                  <div>
                    <p className="text-sm font-bold dark:text-white">Active Notifications</p>
                    <p className="text-[10px] text-slate-500 uppercase font-bold tracking-tighter">Real-time signal alerts</p>
                  </div>
                </div>
                <button className="w-11 h-5 rounded-full bg-blue-600 relative shadow-lg shadow-blue-600/30">
                  <div className="absolute top-0.5 translate-x-6 w-4 h-4 rounded-full bg-white shadow-md" />
                </button>
              </div>
            </div>
          </section>

          {/* Account Section */}
          <section className="bg-white dark:bg-brand-surface rounded-2xl p-8 shadow-xl border border-gray-100 dark:border-slate-700/50">
            <h2 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-8">security cluster</h2>
            <div className="space-y-4">
              {profile?.isAdmin && (
                <button 
                  onClick={() => navigate('/admin')}
                  className="w-full flex items-center justify-between p-4 bg-blue-600/5 hover:bg-blue-600/10 rounded-xl transition-all group border border-blue-500/10"
                >
                  <div className="flex items-center gap-3">
                    <Shield className="text-blue-500" size={20} />
                    <span className="text-sm font-bold dark:text-white">Privileged Command Center</span>
                  </div>
                  <ArrowLeft size={16} className="rotate-180 text-blue-500 group-hover:translate-x-2 transition-transform" />
                </button>
              )}
              <button 
                onClick={() => auth.signOut()}
                className="w-full flex items-center justify-between p-4 bg-red-600/5 hover:bg-red-600/10 rounded-xl transition-all group border border-red-500/10"
              >
                <div className="flex items-center gap-3">
                  <LogOut className="text-red-500" size={20} />
                  <span className="text-sm font-bold text-red-500">Terminate Session</span>
                </div>
                <div className="text-[10px] text-red-500 font-bold uppercase tracking-tighter opacity-0 group-hover:opacity-100 transition-opacity">Disconnect</div>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
