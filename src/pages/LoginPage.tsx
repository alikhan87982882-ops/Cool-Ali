import React, { useState } from 'react';
import { auth, db } from '../lib/firebase';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  GoogleAuthProvider, 
  signInWithPopup,
  updateProfile
} from 'firebase/auth';
import { doc, setDoc, serverTimestamp, getDoc } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { MessageSquare, Mail, Lock, User, Chrome } from 'lucide-react';

export default function LoginPage() {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      if (isLogin) {
        await signInWithEmailAndPassword(auth, email, password);
      } else {
        // Check if registration is enabled
        const settingsSnap = await getDoc(doc(db, 'admin', 'settings'));
        if (settingsSnap.exists()) {
          const settings = settingsSnap.data();
          if (settings && settings.registrationEnabled === false) {
            throw new Error("Registration is currently disabled by the administrator.");
          }
        }

        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        const user = userCredential.user;
        
        await updateProfile(user, { displayName: username });
        // The user profile document creation is handled by AuthContext.onSnapshot
      }
      navigate('/');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAuth = async () => {
    setLoading(true);
    setError('');
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
      navigate('/');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-brand-deep text-slate-200">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md bg-brand-surface rounded-2xl shadow-2xl overflow-hidden border border-slate-700/50"
      >
        <div className="p-8">
          <div className="flex flex-col items-center mb-8">
            <div className="w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center text-white mb-4 shadow-xl shadow-blue-500/20">
              <MessageSquare size={32} />
            </div>
            <h1 className="text-3xl font-bold text-white font-sans tracking-tight">NindoraChat</h1>
            <p className="text-slate-400 font-sans mt-1 uppercase text-[10px] tracking-widest font-bold">Connect Instantly</p>
          </div>

          <form onSubmit={handleAuth} className="space-y-4">
            {!isLogin && (
              <div className="relative">
                <User className="absolute left-3 top-3.5 text-slate-500" size={18} />
                <input
                  type="text"
                  placeholder="Username"
                  className="w-full pl-10 pr-4 py-3 bg-brand-deep border border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 text-white outline-none transition-all placeholder-slate-500"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required={!isLogin}
                />
              </div>
            )}
            <div className="relative">
              <Mail className="absolute left-3 top-3.5 text-slate-500" size={18} />
              <input
                type="email"
                placeholder="Email Address"
                className="w-full pl-10 pr-4 py-3 bg-brand-deep border border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 text-white outline-none transition-all placeholder-slate-500"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="relative">
              <Lock className="absolute left-3 top-3.5 text-slate-500" size={18} />
              <input
                type="password"
                placeholder="Password"
                className="w-full pl-10 pr-4 py-3 bg-brand-deep border border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 text-white outline-none transition-all placeholder-slate-500"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            {error && (
              <p className="text-sm text-red-400 bg-red-900/20 p-3 rounded-lg border border-red-900/30">
                {error}
              </p>
            )}

            <button
              disabled={loading}
              className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl transition-all font-sans disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-blue-600/20"
            >
              {loading ? 'Processing...' : isLogin ? 'Sign In' : 'Create Account'}
            </button>
          </form>

          <div className="mt-6 flex items-center justify-between">
            <hr className="w-full border-slate-700/50" />
            <span className="px-3 text-xs text-slate-500 uppercase font-sans font-bold tracking-tighter">Or connectivity</span>
            <hr className="w-full border-slate-700/50" />
          </div>

          <button
            onClick={handleGoogleAuth}
            className="w-full mt-6 py-3 flex items-center justify-center gap-2 bg-brand-deep text-slate-200 border border-slate-700 rounded-xl hover:bg-slate-800 transition-all font-sans font-medium"
          >
            <Chrome size={20} className="text-blue-500" />
            Sign in with Google
          </button>

          <p className="mt-8 text-center text-slate-400 font-sans text-xs">
            {isLogin ? "Don't have an account? " : "Already have an account? "}
            <button
              onClick={() => setIsLogin(!isLogin)}
              className="text-blue-400 font-bold hover:underline"
            >
              {isLogin ? 'Sign Up' : 'Sign In'}
            </button>
          </p>
        </div>
      </motion.div>
    </div>
  );
}
