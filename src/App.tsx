import React, { Suspense, lazy, useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { NotificationManager } from './components/NotificationManager';
import { motion, AnimatePresence } from 'motion/react';
import { db } from './lib/firebase';
import { doc, onSnapshot } from 'firebase/firestore';
import { Radio, X } from 'lucide-react';

// Lazy load components
const LoginPage = lazy(() => import('./pages/LoginPage'));
const ChatPage = lazy(() => import('./pages/ChatPage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));

function AnnouncementBanner() {
  const [announcement, setAnnouncement] = useState<{ text: string, active: boolean } | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const { user } = useAuth();

  useEffect(() => {
    if (!user) return;
    const unsubscribe = onSnapshot(doc(db, 'system', 'announcement'), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data() as { text: string, active: boolean };
        setAnnouncement(data);
        // We could store dismissed state in localStorage keyed by timestamp if we wanted persistence
      }
    });
    return () => unsubscribe();
  }, [user]);

  if (!announcement || !announcement.active || dismissed) return null;

  return (
    <motion.div 
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white py-2 px-4 flex items-center justify-between text-sm font-medium z-[100] relative shadow-lg"
    >
      <div className="flex items-center gap-2 flex-1 justify-center">
        <div className="h-2 w-2 bg-red-400 rounded-full animate-ping" />
        <Radio size={14} className="text-blue-100" />
        <span className="truncate max-w-[80vw]">{announcement.text}</span>
      </div>
      <button 
        onClick={() => setDismissed(true)}
        className="p-1 hover:bg-white/20 rounded-full transition-colors shrink-0"
      >
        <X size={16} />
      </button>
    </motion.div>
  );
}

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, profile, loading } = useAuth();

  if (loading) return <div className="h-screen w-screen flex items-center justify-center bg-brand-deep text-white font-sans">Loading NindoraChat...</div>;
  if (!user) return <Navigate to="/login" />;
  if (profile?.isBanned) return <div className="h-screen w-screen flex items-center justify-center bg-red-950 text-white font-sans p-8 text-center border-t-4 border-red-600">Your account has been suspended indefinitely. Contact support if you believe this is an error.</div>;

  return <>{children}</>;
};

const AdminRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { profile, loading } = useAuth();

  if (loading) return <div className="h-screen w-screen flex items-center justify-center bg-brand-deep text-white font-sans">Verifying Security Token...</div>;
  if (!profile?.isAdmin) return <Navigate to="/" />;

  return <>{children}</>;
};

export default function App() {
  return (
    <AuthProvider>
      <NotificationManager>
        <BrowserRouter>
          <div className="min-h-screen bg-white dark:bg-brand-deep transition-colors duration-300 text-gray-900 dark:text-slate-200 flex flex-col">
            <AnnouncementBanner />
            <Suspense fallback={<div className="h-screen w-screen flex items-center justify-center bg-brand-deep text-slate-200">Synchronizing...</div>}>
              <AnimatePresence mode="wait">
                <Routes>
                  <Route path="/login" element={<LoginPage />} />
                  <Route
                    path="/"
                    element={
                      <ProtectedRoute>
                        <ChatPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin"
                    element={
                      <AdminRoute>
                        <AdminPage />
                      </AdminRoute>
                    }
                  />
                  <Route
                    path="/settings"
                    element={
                      <ProtectedRoute>
                        <SettingsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="*" element={<Navigate to="/" />} />
                </Routes>
              </AnimatePresence>
            </Suspense>
          </div>
        </BrowserRouter>
      </NotificationManager>
    </AuthProvider>
  );
}
