import React, { useEffect } from 'react';
import OneSignal from 'react-onesignal';
import { getToken, onMessage } from 'firebase/messaging';
import { messaging } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';

export const NotificationManager: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();

  useEffect(() => {
    const initNotifications = async () => {
      // 1. OneSignal Initialization
      const oneSignalAppId = (import.meta as any).env.VITE_ONESIGNAL_APP_ID;
      
      if (oneSignalAppId && typeof window !== 'undefined') {
        const win = window as any;
        // Robust check for existing initialization
        if (win._oneSignalInitialized === oneSignalAppId || (win.OneSignal && win.OneSignal.initialized)) {
          console.log("OneSignal already initialized");
          return;
        }

        try {
          await OneSignal.init({
            appId: oneSignalAppId,
            allowLocalhostAsSecureOrigin: true,
          });
          win._oneSignalInitialized = oneSignalAppId;
          console.log("OneSignal initialized successfully");
        } catch (err: any) {
          // If already initialized, we just mark it as such and move on
          if (err?.message?.includes('already initialized') || err?.message?.includes('match existing apps')) {
             win._oneSignalInitialized = oneSignalAppId;
             console.log("OneSignal was already initialized (caught exception)");
          } else {
             console.error("OneSignal initialization failed", err);
          }
        }
      } else if (!oneSignalAppId) {
        console.warn("OneSignal App ID missing in environment variables");
      }

      // 2. FCM Initialization
      if (messaging && typeof window !== 'undefined' && 'Notification' in window) {
        try {
          if (Notification.permission === 'granted') {
            const token = await getToken(messaging);
            if (token) {
              console.log("FCM Token generated:", token);
            }
          } else if (Notification.permission === 'default') {
            console.log("Notification permission not yet requested.");
          } else {
            console.warn("Notification permission was blocked by the user.");
          }

          onMessage(messaging, (payload) => {
            console.log("Message received in foreground: ", payload);
          });
        } catch (err: any) {
          if (err.code === 'messaging/permission-blocked') {
            console.warn("FCM registration failed: Notification permission blocked.");
          } else {
            console.error("An error occurred while retrieving token. ", err);
          }
        }
      }
    };

    initNotifications();
  }, []);

  // When user logs in, we can sync external user ID if needed
  useEffect(() => {
    const oneSignalAppId = (import.meta as any).env.VITE_ONESIGNAL_APP_ID;
    if (user && oneSignalAppId) {
      OneSignal.login(user.uid);
    } else if (!user && oneSignalAppId) {
      OneSignal.logout();
    }
  }, [user]);

  return <>{children}</>;
};
