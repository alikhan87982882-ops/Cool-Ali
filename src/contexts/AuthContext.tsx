import React, { createContext, useContext, useEffect, useState } from 'react';
import { auth, db } from '../lib/firebase';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { doc, onSnapshot, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { UserProfile } from '../types';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrorHandler';

interface AuthContextType {
  user: FirebaseUser | null;
  profile: UserProfile | null;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType>({ user: null, profile: null, loading: true });

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  // Auth subscription
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (!u) {
        setProfile(null);
        setLoading(false);
      }
    });
    return () => unsubscribeAuth();
  }, []);

  // Profile subscription and creation
  useEffect(() => {
    if (!user) return;

    const userDocRef = doc(db, 'users', user.uid);
    const unsubscribeProfile = onSnapshot(userDocRef, async (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data() as UserProfile;
        
        // --- SECURITY ENFORCEMENT ---
        if (data.isBanned) {
          console.warn("USER IS BANNED. LOGGING OUT.");
          auth.signOut();
          setProfile(null);
          setLoading(false);
          return;
        }

        // Force admin status for your email if it's not set
        if (user.email?.toLowerCase() === 'alikhan87982882@gmail.com' && !data.isAdmin) {
          await updateDoc(userDocRef, { isAdmin: true });
          data.isAdmin = true;
        }
        // Background migration: Add usernameLower if missing
        if (!data.usernameLower && data.username) {
          updateDoc(userDocRef, { usernameLower: data.username.toLowerCase() }).catch(console.error);
        }
        setProfile(data);
      } else {
        const isAdminUser = user.email?.toLowerCase() === 'alikhan87982882@gmail.com';
        const username = user.displayName || user.email?.split('@')[0] || 'User';
        const newProfile: UserProfile = {
          userId: user.uid,
          username: username,
          usernameLower: username.toLowerCase(),
          email: user.email || '',
          profilePicture: user.photoURL || '',
          onlineStatus: true,
          isAdmin: isAdminUser,
          isBanned: false,
          lastSeen: serverTimestamp(),
          showOnlineStatus: true,
        };
        
        try {
          await setDoc(userDocRef, newProfile);
          
          if (isAdminUser) {
            const adminDocRef = doc(db, 'admin', 'settings');
            await setDoc(adminDocRef, {
              imageSendingEnabled: true,
              chatbotEnabled: true,
              registrationEnabled: true
            }, { merge: true });
          }
        } catch (e) {
          handleFirestoreError(e, OperationType.WRITE, `users/${user.uid} or admin/settings`);
        }
      }

      setLoading(false);
    }, (error) => {
      console.error("Profile onSnapshot error:", error);
      handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
      setLoading(false);
    });

    return () => unsubscribeProfile();
  }, [user]);

  // Presence management
  useEffect(() => {
    if (!user || !profile) return;
    
    const userDocRef = doc(db, 'users', user.uid);
    
    const setOnline = async () => {
      try {
        await updateDoc(userDocRef, {
          onlineStatus: true,
          lastSeen: serverTimestamp(),
        });
      } catch (e) {
        console.error("Presence status update failed", e);
      }
    };
    
    setOnline();

    const handleDisconnect = () => {
      if (!auth.currentUser) return;
      updateDoc(userDocRef, {
        onlineStatus: false,
        lastSeen: serverTimestamp(),
      }).catch((e) => {
        // Ignore disconnect errors as they frequently happen during navigation/logout
      });
    };

    window.addEventListener('beforeunload', handleDisconnect);
    
    return () => {
      window.removeEventListener('beforeunload', handleDisconnect);
      handleDisconnect();
    };
  }, [user, profile?.userId]); // Using userId as a stable dependency for existence

  return (
    <AuthContext.Provider value={{ user, profile, loading }}>
      {children}
    </AuthContext.Provider>
  );
};
