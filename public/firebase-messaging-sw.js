/* eslint-disable no-undef */
importScripts('https://www.gstatic.com/firebasejs/10.7.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.7.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyCz4nEMIr6vnCC-QyX-AK-AOguNa_SUDuI",
  authDomain: "gen-lang-client-0927770357.firebaseapp.com",
  projectId: "gen-lang-client-0927770357",
  storageBucket: "gen-lang-client-0927770357.firebasestorage.app",
  messagingSenderId: "1079160729564",
  appId: "1:1079160729564:web:2cdff8870592daf3742919"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  console.log('[firebase-messaging-sw.js] Received background message ', payload);
  const notificationTitle = payload.notification.title;
  const notificationOptions = {
    body: payload.notification.body,
    icon: '/icon-192x192.png'
  };

  self.registration.showNotification(notificationTitle, notificationOptions);
});
