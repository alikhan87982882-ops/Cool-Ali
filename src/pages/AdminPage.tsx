import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../lib/firebase';
import { collection, query, onSnapshot, doc, updateDoc, deleteDoc, getDocs, orderBy, serverTimestamp, setDoc, addDoc, where } from 'firebase/firestore';
import { motion } from 'motion/react';
import { Shield, Users, MessageSquare, Ban, Trash2, Send, ArrowLeft, ToggleLeft, ToggleRight, Radio, Search, Plus, Settings } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { UserProfile, AdminSettings, RoleConfig } from '../types';
import { formatDistanceToNow } from 'date-fns';

export default function AdminPage() {
  const { profile, user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [roles, setRoles] = useState<RoleConfig[]>([]);
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [editingRole, setEditingRole] = useState<Partial<RoleConfig> | null>(null);
  const [newPermission, setNewPermission] = useState('');
  const [settings, setSettings] = useState<AdminSettings>({
    imageSendingEnabled: true,
    chatbotEnabled: true,
    registrationEnabled: true
  });
  const [reports, setReports] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'users' | 'roles' | 'settings' | 'reports'>('users');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Protect Admin Route - Redirect non-admins or unauthorized users
  useEffect(() => {
    if (!authLoading && (!profile?.isAdmin && user?.email !== 'alikhan87982882@gmail.com')) {
      navigate('/');
    }
  }, [profile, user, authLoading, navigate]);

  if (authLoading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-900">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  const isOwner = user?.email === 'alikhan87982882@gmail.com';

  if (!profile?.isAdmin && !isOwner) {
    return null; // Will navigate away via useEffect
  }

  // Fetch users
  useEffect(() => {
    if ((!profile?.isAdmin && !isOwner) || !user) return;
    const q = query(collection(db, 'users'), orderBy('lastSeen', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setUsers(snapshot.docs.map(d => ({ userId: d.id, ...d.data() } as UserProfile)));
    }, (err) => {
      console.error("Admin fetch users failed:", err);
    });
    return () => unsubscribe();
  }, [profile?.isAdmin, user]);

  // Fetch settings
  useEffect(() => {
    if (!user) return;
    const unsubscribe = onSnapshot(doc(db, 'admin', 'settings'), (d) => {
      if (d.exists()) setSettings(d.data() as AdminSettings);
    });
    return () => unsubscribe();
  }, [user]);

  // Fetch roles
  useEffect(() => {
    if (!user || (!profile?.isAdmin && !isOwner)) return;
    const unsubscribe = onSnapshot(collection(db, 'roles'), (s) => {
      setRoles(s.docs.map(d => ({ id: d.id, ...d.data() } as RoleConfig)));
    });
    return () => unsubscribe();
  }, [user, profile?.isAdmin, isOwner]);

  // Fetch reports
  useEffect(() => {
    if (!user || (!profile?.isAdmin && !isOwner)) return;
    const q = query(collection(db, 'system', 'reports', 'items'), orderBy('timestamp', 'desc'));
    const unsubscribe = onSnapshot(q, (s) => {
      setReports(s.docs.map(d => ({ id: d.id, ...d.data() })));
    }, (err) => {
      console.error("Fetch reports failed:", err);
    });
    return () => unsubscribe();
  }, [user, profile?.isAdmin, isOwner]);

  const resolveReport = async (reportId: string, status: string) => {
    await updateDoc(doc(db, 'system', 'reports', 'items', reportId), { status });
  };

  const toggleBan = async (userId: string, currentStatus: boolean) => {
    const targetUser = users.find(u => u.userId === userId);
    if (targetUser?.email?.toLowerCase() === 'alikhan87982882@gmail.com' || targetUser?.isAdmin) {
      alert("CRITICAL ERROR: Cannot ban a protected operative (Admin/Owner). Status locked.");
      return;
    }
    await updateDoc(doc(db, 'users', userId), { isBanned: !currentStatus });
  };

  const deleteUser = async (userId: string) => {
    if (window.confirm("Are you sure? This will delete the user's profile.")) {
      await deleteDoc(doc(db, 'users', userId));
    }
  };

  const handleSaveRole = async () => {
    if (!editingRole?.name) return;
    const roleId = editingRole.id || editingRole.name.toLowerCase().replace(/\s+/g, '_');
    try {
      await setDoc(doc(db, 'roles', roleId), {
        name: editingRole.name,
        permissions: editingRole.permissions || [],
        color: editingRole.color || '#3b82f6'
      });
      setShowRoleModal(false);
      setEditingRole(null);
    } catch (err) {
      console.error("Save role failed:", err);
      alert("Permission denied. Only the global owner can manage rules.");
    }
  };

  const handleDeleteRole = async (roleId: string) => {
    if (!window.confirm("Delete this role?")) return;
    await deleteDoc(doc(db, 'roles', roleId));
  };

  const handleAssignRole = async (userId: string, roleId: string) => {
    await updateDoc(doc(db, 'users', userId), { role: roleId });
  };

  const handleToggleSetting = async (key: keyof AdminSettings) => {
    const newSettings = { ...settings, [key]: !settings[key] };
    await setDoc(doc(db, 'admin', 'settings'), newSettings);
  };

  const handleBroadcast = async () => {
    if (!broadcastMessage.trim() || !user) return;
    setLoading(true);
    try {
      // Find all public communities
      const q = query(collection(db, 'conversations'), where('isCommunity', '==', true));
      const communitySnap = await getDocs(q);
      
      const broadcastData = {
        senderId: 'SYSTEM',
        senderName: 'SYSTEM BROADCAST',
        text: broadcastMessage,
        timestamp: serverTimestamp(),
        type: 'text',
        isOwner: true
      };

      const promises = communitySnap.docs.map(async (communityDoc) => {
        // Add message to community
        await addDoc(collection(db, 'conversations', communityDoc.id, 'messages'), broadcastData);
        // Update last message
        await updateDoc(doc(db, 'conversations', communityDoc.id), {
          lastMessage: `[BROADCAST]: ${broadcastMessage}`,
          lastMessageTime: serverTimestamp()
        });
      });

      await Promise.all(promises);
      
      // Update global announcement banner
      await setDoc(doc(db, 'system', 'announcement'), {
        text: broadcastMessage,
        timestamp: serverTimestamp(),
        active: true
      }, { merge: true });

      alert(`Broadcast transmitted to ${communitySnap.size} communities and updated global banner.`);
      setBroadcastMessage('');
    } catch (err) {
      console.error("Broadcast failed:", err);
      alert("Broadcast transmission failed. Check console for details.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearAnnouncement = async () => {
    setLoading(true);
    try {
      await updateDoc(doc(db, 'system', 'announcement'), {
        active: false
      });
      alert("Global announcement cleared.");
    } catch (err) {
      console.error("Failed to clear announcement:", err);
    } finally {
      setLoading(false);
    }
  };

  const filteredUsers = users.filter(u => {
    const username = u.username || '';
    const email = u.email || '';
    return username.toLowerCase().includes(searchTerm.toLowerCase()) || 
           email.toLowerCase().includes(searchTerm.toLowerCase());
  });

  return (
    <div className="min-h-screen bg-white dark:bg-brand-deep p-4 md:p-8 font-sans transition-colors duration-300">
      <div className="max-w-6xl mx-auto">
        <header className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-4">
            <button onClick={() => navigate('/')} className="p-2 hover:bg-gray-200 dark:hover:bg-slate-700/50 rounded-full transition-all text-slate-500">
              <ArrowLeft size={24} />
            </button>
            <div>
              <h1 className="text-2xl font-bold dark:text-white flex items-center gap-2">
                <Shield className="text-blue-500" /> {isOwner ? 'Owner Dashboard' : 'Admin Dashboard'}
              </h1>
              <p className="text-sm text-slate-500 uppercase tracking-widest text-[10px] font-bold">System Management</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <p className="text-xs font-bold text-blue-500 uppercase tracking-tighter">Privileged Access</p>
              <p className="text-sm dark:text-slate-400 font-medium">{profile?.email}</p>
            </div>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main Controls */}
          <div className="lg:col-span-2 space-y-8">
            {/* Tabs */}
            <div className="flex gap-2 p-1 bg-gray-100 dark:bg-brand-surface rounded-xl w-fit overflow-x-auto">
              <button 
                onClick={() => setActiveTab('users')}
                className={`px-4 py-2 rounded-lg text-[10px] font-bold uppercase tracking-widest transition-all whitespace-nowrap ${activeTab === 'users' ? 'bg-white dark:bg-brand-deep text-blue-500 shadow-sm' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
              >
                Users
              </button>
              <button 
                onClick={() => setActiveTab('reports')}
                className={`px-4 py-2 rounded-lg text-[10px] font-bold uppercase tracking-widest transition-all whitespace-nowrap ${activeTab === 'reports' ? 'bg-white dark:bg-brand-deep text-blue-500 shadow-sm' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
              >
                Security Alerts {reports.filter(r => r.status === 'urgent').length > 0 && <span className="ml-1 w-2 h-2 bg-red-500 rounded-full inline-block animate-pulse" />}
              </button>
              <button 
                onClick={() => setActiveTab('roles')}
                className={`px-4 py-2 rounded-lg text-[10px] font-bold uppercase tracking-widest transition-all whitespace-nowrap ${activeTab === 'roles' ? 'bg-white dark:bg-brand-deep text-blue-500 shadow-sm' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
              >
                Roles
              </button>
              <button 
                onClick={() => setActiveTab('settings')}
                className={`px-4 py-2 rounded-lg text-[10px] font-bold uppercase tracking-widest transition-all whitespace-nowrap ${activeTab === 'settings' ? 'bg-white dark:bg-brand-deep text-blue-500 shadow-sm' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
              >
                Settings
              </button>
            </div>

            {activeTab === 'users' && (
              <>
                {/* System Status Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-white dark:bg-brand-surface p-6 rounded-2xl shadow-lg border border-gray-100 dark:border-slate-700/50">
                    <div className="flex items-center gap-3 mb-4 text-blue-500">
                      <Users size={24} />
                      <h3 className="font-bold text-[10px] uppercase tracking-widest dark:text-slate-400">Total Users</h3>
                    </div>
                    <p className="text-3xl font-bold dark:text-white">{users.length}</p>
                    <p className="text-xs text-slate-500 mt-1 uppercase tracking-tighter font-bold">Global Accounts</p>
                  </div>
                  <div className="bg-white dark:bg-brand-surface p-6 rounded-2xl shadow-lg border border-gray-100 dark:border-slate-700/50">
                    <div className="flex items-center gap-3 mb-4 text-green-500">
                      <Radio size={24} />
                      <h3 className="font-bold text-[10px] uppercase tracking-widest dark:text-slate-400">Live Now</h3>
                    </div>
                    <p className="text-3xl font-bold dark:text-white">{users.filter(u => u.onlineStatus).length}</p>
                    <p className="text-xs text-slate-500 mt-1 uppercase tracking-tighter font-bold">Users Online</p>
                  </div>
                  <div className="bg-white dark:bg-brand-surface p-6 rounded-2xl shadow-lg border border-gray-100 dark:border-slate-700/50">
                    <div className="flex items-center gap-3 mb-4 text-orange-500">
                      <Ban size={24} />
                      <h3 className="font-bold text-[10px] uppercase tracking-widest dark:text-slate-400">Suspended</h3>
                    </div>
                    <p className="text-3xl font-bold dark:text-white">{users.filter(u => u.isBanned).length}</p>
                    <p className="text-xs text-slate-500 mt-1 uppercase tracking-tighter font-bold">Blocked Access</p>
                  </div>
                </div>

                {/* User List Management */}
                <div className="bg-white dark:bg-brand-surface rounded-2xl shadow-lg border border-gray-100 dark:border-slate-700/50 overflow-hidden">
                  <div className="p-6 border-b border-gray-100 dark:border-slate-700/50 flex items-center justify-between flex-wrap gap-4">
                    <h2 className="font-bold dark:text-white">User Management</h2>
                    <div className="relative w-full sm:w-64">
                      <Search className="absolute left-3 top-2.5 text-slate-500" size={16} />
                      <input
                        type="text"
                        placeholder="Search users..."
                        className="w-full pl-9 pr-4 py-2 bg-gray-50 dark:bg-brand-deep border border-transparent dark:border-slate-700/30 rounded-xl text-sm outline-none dark:text-white focus:ring-1 focus:ring-blue-500/50 transition-all"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead className="bg-gray-50 dark:bg-slate-800/50">
                        <tr>
                          <th className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest">User</th>
                          <th className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest">Role</th>
                          <th className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-slate-700/50">
                        {filteredUsers.map((u, i) => (
                          <tr key={`${u.userId}-${i}`} className="hover:bg-gray-50 dark:hover:bg-slate-700/20 transition-colors">
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-3">
                                <div className="h-10 w-10 flex-shrink-0 rounded-xl bg-slate-200 dark:bg-slate-700 flex items-center justify-center overflow-hidden border border-slate-600/20">
                                  {u.profilePicture ? <img src={u.profilePicture} className="h-full w-full object-cover" /> : <Users size={20} className="text-slate-500" />}
                                </div>
                                <div className="min-w-0">
                                  <p className="text-sm font-bold dark:text-white truncate">{u.username}</p>
                                  <p className="text-xs text-slate-500 truncate">{u.email}</p>
                                </div>
                              </div>
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap">
                              {isOwner ? (
                                <select 
                                  value={u.role || ''} 
                                  onChange={(e) => handleAssignRole(u.userId, e.target.value)}
                                  className="bg-gray-50 dark:bg-brand-deep text-[10px] font-bold uppercase tracking-widest p-1.5 rounded-lg outline-none border border-transparent focus:border-blue-500/50 dark:text-white"
                                >
                                  <option value="">No Role</option>
                                  {roles.map(r => (
                                    <option key={r.id} value={r.id}>{r.name}</option>
                                  ))}
                                </select>
                              ) : (
                                <span className={`px-2 py-0.5 text-[9px] font-bold rounded-md uppercase tracking-tighter ${u.isAdmin ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'}`}>
                                  {u.isAdmin ? 'Admin' : (u.role ? roles.find(r => r.id === u.role)?.name || 'Member' : 'Member')}
                                </span>
                              )}
                            </td>
                            <td className="px-6 py-4 text-right space-x-2 whitespace-nowrap">
                              {!u.isAdmin && (
                                <>
                                  <button 
                                    onClick={() => toggleBan(u.userId, u.isBanned)} 
                                    className={`p-2 rounded-lg transition-all ${u.isBanned ? 'bg-green-500/10 text-green-500 hover:bg-green-500/20' : 'bg-orange-500/10 text-orange-500 hover:bg-orange-500/20'}`}
                                    title={u.isBanned ? "Unban User" : "Ban User"}
                                  >
                                    <Ban size={16} />
                                  </button>
                                  <button 
                                    onClick={() => deleteUser(u.userId)}
                                    className="p-2 bg-red-500/10 text-red-500 hover:bg-red-500/20 rounded-lg transition-all"
                                    title="Delete User"
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'roles' && (
              <div className="bg-white dark:bg-brand-surface rounded-2xl shadow-lg border border-gray-100 dark:border-slate-700/50 overflow-hidden">
                <div className="p-6 border-b border-gray-100 dark:border-slate-700/50 flex items-center justify-between">
                  <div>
                    <h2 className="font-bold dark:text-white">Role Management</h2>
                    <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold">Define permissions & assignments</p>
                  </div>
                  <button 
                    onClick={() => {
                      setEditingRole({ name: '', permissions: [], color: '#3b82f6' });
                      setShowRoleModal(true);
                    }}
                    className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold uppercase tracking-widest hover:bg-blue-500 transition-all shadow-lg shadow-blue-600/20"
                  >
                    Create Role
                  </button>
                </div>
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                  {roles.map((role, i) => (
                    <div key={`${role.id}-${i}`} className="p-5 bg-gray-50 dark:bg-brand-deep rounded-2xl border border-gray-100 dark:border-slate-700/30 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between mb-4">
                          <h3 className="font-bold dark:text-white flex items-center gap-2">
                            <div className="w-3 h-3 rounded-full" style={{ backgroundColor: role.color }} />
                            {role.name}
                          </h3>
                          <div className="flex gap-2">
                            <button 
                              onClick={() => {
                                setEditingRole(role);
                                setShowRoleModal(true);
                              }}
                              className="p-2 hover:bg-gray-200 dark:hover:bg-slate-700 rounded-lg text-slate-500 transition-all"
                            >
                              <Settings size={14} />
                            </button>
                            <button 
                              onClick={() => handleDeleteRole(role.id)}
                              className="p-2 hover:bg-red-500/10 rounded-lg text-red-500 transition-all"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2 mb-4">
                          {role.permissions.map((p, i) => (
                            <span key={i} className="px-2 py-0.5 bg-blue-500/10 text-blue-500 text-[8px] font-bold uppercase tracking-widest rounded-md">
                              {p}
                            </span>
                          ))}
                          {role.permissions.length === 0 && <p className="text-[10px] text-slate-500 italic">No permissions defined</p>}
                        </div>
                      </div>
                      <p className="text-[10px] text-slate-500 uppercase font-bold tracking-tighter">
                        Used by {users.filter(u => u.role === role.id).length} users
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'reports' && (
              <div className="space-y-6">
                <div className="bg-white dark:bg-brand-surface rounded-2xl shadow-lg border border-gray-100 dark:border-slate-700/50 overflow-hidden">
                  <div className="p-6 border-b border-gray-100 dark:border-slate-700/50">
                    <h2 className="font-bold dark:text-white flex items-center gap-2">
                       <Shield className="text-red-500" size={20} /> Integrity Violations & Reports
                    </h2>
                    <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold mt-1">Live security log</p>
                  </div>
                  <div className="divide-y divide-gray-100 dark:divide-slate-700/50">
                    {reports.length === 0 ? (
                      <div className="p-12 text-center">
                        <Shield className="mx-auto text-slate-300 mb-4" size={48} />
                        <p className="text-slate-500 text-sm font-medium">No security breaches detected.</p>
                      </div>
                    ) : (
                      reports.map(report => (
                        <div key={report.id} className="p-6 hover:bg-gray-50 dark:hover:bg-slate-700/10 transition-all">
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex gap-4">
                              <div className={`mt-1 p-2 rounded-xl ${report.status === 'urgent' ? 'bg-red-500/10 text-red-500' : 'bg-blue-500/10 text-blue-500'}`}>
                                <Shield size={20} />
                              </div>
                              <div>
                                <div className="flex items-center gap-2 mb-1">
                                  <span className={`text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-md ${report.status === 'urgent' ? 'bg-red-500 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'}`}>
                                    {report.status}
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-tighter">
                                    {report.timestamp?.toDate ? formatDistanceToNow(report.timestamp.toDate(), { addSuffix: true }) : 'Just now'}
                                  </span>
                                </div>
                                <h4 className="font-bold dark:text-white text-sm">Target: {report.targetName}</h4>
                                <p className="text-xs text-slate-500 mt-1 uppercase font-bold tracking-tighter truncate max-w-[200px]">Email: {report.targetEmail}</p>
                                <p className="text-sm font-medium mt-2 text-red-600 dark:text-red-400">{report.reason}</p>
                                <p className="text-[10px] text-slate-500 mt-1 italic">Reported by: {report.reporterName}</p>
                              </div>
                            </div>
                            <div className="flex flex-col gap-2">
                              {report.status !== 'resolved' && (
                                <>
                                  <button 
                                    onClick={() => {
                                      const userToBan = users.find(u => u.userId === report.targetId);
                                      if (userToBan) toggleBan(userToBan.userId, userToBan.isBanned);
                                      resolveReport(report.id, 'resolved');
                                    }}
                                    className="px-4 py-2 bg-red-600 text-white text-[10px] font-bold uppercase tracking-widest rounded-xl hover:bg-red-500 transition-all shadow-lg shadow-red-600/20"
                                  >
                                    BAN OPERATIVE
                                  </button>
                                  <button 
                                    onClick={() => resolveReport(report.id, 'ignored')}
                                    className="px-4 py-2 bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-bold uppercase tracking-widest rounded-xl hover:bg-slate-300 dark:hover:bg-slate-600 transition-all"
                                  >
                                    DISMISS
                                  </button>
                                </>
                              )}
                              {report.status === 'resolved' && (
                                <span className="text-green-500 text-xs font-bold flex items-center gap-1">
                                  <Shield size={14} /> NEUTRALIZED
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'settings' && (
              <div className="bg-white dark:bg-brand-surface rounded-2xl shadow-lg border border-gray-100 dark:border-slate-700/50 overflow-hidden">
                <div className="p-6 border-b border-gray-100 dark:border-slate-700/50">
                  <h2 className="font-bold dark:text-white flex items-center gap-2">
                    <Settings className="text-blue-500" size={20} /> Advanced System Config
                  </h2>
                  <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold mt-1">Manage global application behavior</p>
                </div>
                <div className="p-6 space-y-8">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {[
                      { id: 'imageSendingEnabled', label: 'Image Uplink', desc: 'Secure image transmission' },
                      { id: 'chatbotEnabled', label: 'Nindora AI Intelligence', desc: 'Gemini-powered neural assistant' },
                      { id: 'registrationEnabled', label: 'Open Registration', desc: 'New operative acquisition' }
                    ].map(item => (
                      <div key={item.id} className="p-6 bg-gray-50 dark:bg-brand-deep rounded-2xl border border-gray-100 dark:border-slate-700/30 flex items-center justify-between">
                        <div>
                          <p className="text-sm font-bold dark:text-white capitalize">{item.label}</p>
                          <p className="text-[10px] text-slate-500 uppercase font-bold tracking-tighter mt-1">{item.desc}</p>
                        </div>
                        <button
                          onClick={() => handleToggleSetting(item.id as keyof AdminSettings)}
                          className={`w-14 h-7 rounded-full transition-all relative ${settings[item.id as keyof AdminSettings] ? 'bg-blue-600 shadow-lg shadow-blue-600/30' : 'bg-slate-300 dark:bg-slate-800'}`}
                        >
                          <div className={`absolute top-1 w-5 h-5 rounded-full bg-white transition-transform shadow-md ${settings[item.id as keyof AdminSettings] ? 'translate-x-8' : 'translate-x-1'}`} />
                        </button>
                      </div>
                    ))}
                  </div>
                  
                  <div className="p-6 bg-blue-600/5 rounded-2xl border border-blue-500/10">
                    <div className="flex items-center gap-3 mb-4">
                      <Shield className="text-blue-500" size={20} />
                      <div>
                        <h4 className="text-sm font-bold dark:text-white">Security Infrastructure</h4>
                        <p className="text-[10px] text-slate-500 uppercase font-bold tracking-widest">Auto-Mitigation Profile</p>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      NindoraChat is currently operating under "Active Defense" rules. All document modifications are validated against cryptographic identity tokens. Reporting a "Security Breach" from a user profile triggers an urgent investigate alert in your Security log.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Sidebar Controls */}
          <div className="space-y-8">
            {/* System Controls */}
            <div className="bg-white dark:bg-brand-surface p-6 rounded-2xl shadow-lg border border-gray-100 dark:border-slate-700/50">
              <h2 className="font-bold dark:text-white mb-6 flex items-center gap-2">
                <ToggleRight className="text-blue-500" /> System Toggles
              </h2>
              <div className="space-y-6">
                {[
                  { id: 'imageSendingEnabled', label: 'Image Sending', desc: 'Allow users to send images' },
                  { id: 'chatbotEnabled', label: 'Nindora AI Bot', desc: 'Enable Gemini assistance' },
                  { id: 'registrationEnabled', label: 'Registration', desc: 'Allow new user signups' }
                ].map(item => (
                  <div key={item.id} className="flex items-center justify-between group">
                    <div>
                      <p className="text-sm font-semibold dark:text-white group-hover:text-blue-400 transition-colors">{item.label}</p>
                      <p className="text-[10px] text-slate-500 uppercase font-bold tracking-tighter">{item.desc}</p>
                    </div>
                    <button
                      onClick={() => handleToggleSetting(item.id as keyof AdminSettings)}
                      className={`w-11 h-5 rounded-full transition-all relative ${settings[item.id as keyof AdminSettings] ? 'bg-blue-600 shadow-lg shadow-blue-600/30' : 'bg-slate-300 dark:bg-brand-deep'}`}
                    >
                      <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-md ${settings[item.id as keyof AdminSettings] ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Broadcast Terminal */}
            <div className="bg-white dark:bg-brand-surface p-6 rounded-2xl shadow-lg border border-gray-100 dark:border-slate-700/50 uppercase tracking-tighter">
              <h2 className="font-bold dark:text-white mb-4 flex items-center gap-2 text-sm">
                <Send className="text-blue-500" /> Broadcast Terminal
              </h2>
              <textarea
                placeholder="Global message..."
                className="w-full h-32 p-4 bg-gray-50 dark:bg-brand-deep border border-transparent dark:border-slate-700/30 rounded-xl text-sm outline-none dark:text-slate-200 focus:ring-1 focus:ring-blue-500/50 mb-4 resize-none transition-all placeholder-slate-600"
                value={broadcastMessage}
                onChange={(e) => setBroadcastMessage(e.target.value)}
              />
              <button
                onClick={handleBroadcast}
                disabled={loading || !broadcastMessage.trim()}
                className="w-full py-3 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-500 transition-all flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20 disabled:grayscale disabled:opacity-50"
              >
                <Send size={18} />
                {loading ? 'Transmitting...' : 'Initiate Broadcast'}
              </button>
              <button
                onClick={handleClearAnnouncement}
                disabled={loading}
                className="w-full mt-4 py-3 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl hover:bg-slate-300 dark:hover:bg-slate-600 transition-all flex items-center justify-center gap-2 border border-slate-300 dark:border-slate-600 shadow-inner"
              >
                Clear Active Banner
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Role Modal */}
      {showRoleModal && editingRole && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowRoleModal(false)} />
          <motion.div 
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white dark:bg-brand-surface w-full max-w-md rounded-3xl shadow-2xl relative overflow-hidden border border-gray-100 dark:border-slate-700/50"
          >
            <div className="p-8">
              <h3 className="text-xl font-bold dark:text-white mb-1">{editingRole.id ? 'Edit Role' : 'Create New Role'}</h3>
              <p className="text-[10px] text-slate-500 uppercase font-bold tracking-widest mb-6">Define identity & permissions</p>
              
              <div className="space-y-6">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2 block">Role Name</label>
                  <input 
                    type="text" 
                    value={editingRole.name} 
                    onChange={e => setEditingRole({ ...editingRole, name: e.target.value })}
                    className="w-full px-4 py-3 bg-gray-50 dark:bg-brand-deep rounded-xl text-sm outline-none border border-transparent focus:border-blue-500/50 dark:text-white"
                    placeholder="e.g. Moderator"
                  />
                </div>
                
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2 block">Brand Color</label>
                  <input 
                    type="color" 
                    value={editingRole.color || '#3b82f6'} 
                    onChange={e => setEditingRole({ ...editingRole, color: e.target.value })}
                    className="w-full h-10 p-0 border-none rounded-xl cursor-pointer bg-transparent"
                  />
                </div>
                
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2 block">Permissions</label>
                  <div className="flex gap-2 mb-3">
                    <input 
                      type="text" 
                      value={newPermission} 
                      onChange={e => setNewPermission(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && newPermission.trim()) {
                          setEditingRole({
                            ...editingRole,
                            permissions: [...(editingRole.permissions || []), newPermission.trim().toLowerCase()]
                          });
                          setNewPermission('');
                        }
                      }}
                      className="flex-1 px-4 py-2 bg-gray-50 dark:bg-brand-deep rounded-xl text-xs outline-none border border-transparent focus:border-blue-500/50 dark:text-white"
                      placeholder="e.g. can_kick, can_ban..."
                    />
                    <button 
                      onClick={() => {
                        if (newPermission.trim()) {
                          setEditingRole({
                            ...editingRole,
                            permissions: [...(editingRole.permissions || []), newPermission.trim().toLowerCase()]
                          });
                          setNewPermission('');
                        }
                      }}
                      className="p-2 bg-blue-600 text-white rounded-xl"
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto pr-2">
                    {editingRole.permissions?.map((p, i) => (
                      <span key={i} className="px-2 py-1 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold uppercase tracking-widest rounded-lg flex items-center gap-2">
                        {p}
                        <button 
                          onClick={() => setEditingRole({
                            ...editingRole,
                            permissions: editingRole.permissions?.filter((_, idx) => idx !== i)
                          })}
                          className="hover:text-red-500"
                        >
                          <Plus className="rotate-45" size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="pt-4 flex gap-3">
                  <button 
                    onClick={() => setShowRoleModal(false)}
                    className="flex-1 py-3 bg-gray-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold rounded-xl text-xs uppercase tracking-widest"
                  >
                    Cancel
                  </button>
                  <button 
                    onClick={handleSaveRole}
                    className="flex-1 py-3 bg-blue-600 text-white font-bold rounded-xl text-xs uppercase tracking-widest shadow-lg shadow-blue-600/20 hover:bg-blue-500 transition-all"
                  >
                    Save Role
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
