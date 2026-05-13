import React, { useState, useEffect, useRef } from 'react';
import { db, auth } from '../lib/firebase';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  addDoc, 
  serverTimestamp, 
  orderBy, 
  limit, 
  doc, 
  setDoc, 
  updateDoc,
  getDocs,
  getDoc,
  or,
  arrayUnion,
  increment,
  deleteDoc
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { motion, AnimatePresence } from 'motion/react';
import { Search, Plus, MoreVertical, Send, Image as ImageIcon, Smile, LogOut, Settings, Shield, User, Circle, Bot, MessageSquare, ExternalLink, Users, Link, PlusCircle, ChevronLeft, Phone, Video } from 'lucide-react';
import { JitsiMeeting } from '@jitsi/react-sdk';
import { formatDistanceToNow } from 'date-fns';
import { UserProfile, Message, Conversation, AdminSettings } from '../types';
import { useNavigate, useLocation } from 'react-router-dom';
import EmojiPicker from 'emoji-picker-react';
import { getChatBotResponse } from '../lib/gemini';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrorHandler';

export default function ChatPage() {
  const { user, profile } = useAuth();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [activeConversation, setActiveConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showUserSearch, setShowUserSearch] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [otherUserTyping, setOtherUserTyping] = useState(false);
  const [adminSettings, setAdminSettings] = useState<AdminSettings | null>(null);
  const [showAddFriendModal, setShowAddFriendModal] = useState(false);
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [activeTab, setActiveTab ] = useState<'chats' | 'communities'>('chats');
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDescription, setNewGroupDescription] = useState('');
  const [isCommunityToggle, setIsCommunityToggle] = useState(true);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [activeCall, setActiveCall] = useState<{ roomName: string; type: 'voice' | 'video' } | null>(null);
  const [selectedProfile, setSelectedProfile] = useState<UserProfile | null>(null);
  const [showGroupMembersModal, setShowGroupMembersModal] = useState(false);
  const [showCommunitySettingsModal, setShowCommunitySettingsModal] = useState(false);
  const [editCommunityName, setEditCommunityName] = useState('');
  const [editCommunityDescription, setEditCommunityDescription] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const location = useLocation();

  // Watch for action and join query params
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const action = params.get('action');
    const joinId = params.get('join');
    
    if (action === 'create-community') {
      setShowCreateGroupModal(true);
      setIsCommunityToggle(true);
    } else if (action === 'create-group') {
      setShowCreateGroupModal(true);
      setIsCommunityToggle(false);
    }
    
    if (joinId) {
      // Check if user is already in communal list or needs to join
      const existing = conversations.find(c => c.id === joinId);
      if (existing) {
        setActiveConversation(existing);
        if (!existing.participants.includes(user?.uid || '')) {
          joinGroup(joinId);
        }
      } else {
        // We might need to fetch the conversation data first if not in snapshot
        joinGroup(joinId);
      }
      // Remove param from URL
      navigate('/', { replace: true });
    }
  }, [location.search, conversations]);

  // Fetch admin settings
  useEffect(() => {
    if (!user) return;
    const unsubscribe = onSnapshot(doc(db, 'admin', 'settings'), (d) => {
      if (d.exists()) setAdminSettings(d.data() as AdminSettings);
    }, (error) => {
      console.error("Admin settings fetch failed:", error);
    });
    return () => unsubscribe();
  }, [user]);

  // Handle typing indicator
  useEffect(() => {
    if (!activeConversation || !user) return;
    const typingDocRef = doc(db, 'conversations', activeConversation.id);
    const timeout = setTimeout(() => {
      if (isTyping) {
        setIsTyping(false);
        updateDoc(typingDocRef, { [`typing.${user.uid}`]: false });
      }
    }, 3000);

    if (inputText.length > 0 && !isTyping) {
      setIsTyping(true);
      updateDoc(typingDocRef, { [`typing.${user.uid}`]: true });
    }

    return () => clearTimeout(timeout);
  }, [inputText, activeConversation, user]);

  // Monitor other user's typing
  useEffect(() => {
    if (!activeConversation || !user) return;
    const otherId = activeConversation.participants.find(p => p !== user.uid);
    if (!otherId) return;

    const unsubscribe = onSnapshot(doc(db, 'conversations', activeConversation.id), (d) => {
      if (d.exists()) {
        const typingMap = d.data().typing || {};
        setOtherUserTyping(!!typingMap[otherId]);
      }
    });
    return () => unsubscribe();
  }, [activeConversation, user]);

  // Fetch conversations (Mine + Public Communities)
  useEffect(() => {
    if (!user) return;
    const q = query(
      collection(db, 'conversations'),
      or(
        where('participants', 'array-contains', user.uid),
        where('isCommunity', '==', true)
      ),
      orderBy('lastMessageTime', 'desc')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const convos = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Conversation));
      // Manually deduplicate just in case Firestore OR query returns duplicates or rapid updates cause issues
      const uniqueConvos = Array.from(new Map(convos.map(c => [c.id, c])).values());
      setConversations(uniqueConvos);
    }, (err) => {
      handleFirestoreError(err, OperationType.LIST, 'conversations');
    });
    return () => unsubscribe();
  }, [user]);

  // Fetch messages for active conversation
  useEffect(() => {
    if (!activeConversation) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'conversations', activeConversation.id, 'messages'),
      orderBy('timestamp', 'desc'),
      limit(50)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const msgs = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Message)).reverse();
      // Deduplicate messages by ID
      const uniqueMsgs = Array.from(new Map(msgs.map(m => [m.id, m])).values());
      
      // Notification Logic
      // Use setMessages callback to avoid messages state as dependency
      setMessages(prev => {
        if (uniqueMsgs.length > prev.length && prev.length > 0) {
          const lastMsg = uniqueMsgs[uniqueMsgs.length - 1];
          if (lastMsg.senderId !== user?.uid) {
            // Play notification sound
            const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2354/2354-preview.mp3');
            audio.volume = 0.5;
            audio.play().catch(() => {});

            // Browser Notification
            if (Notification.permission === 'granted' && document.hidden) {
              new Notification(lastMsg.senderName || 'New Message', {
                body: lastMsg.text,
                icon: '/logo192.png'
              });
            }
          }
        }
        return uniqueMsgs;
      });
      
      setTimeout(() => scrollRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
    });
    return () => unsubscribe();
  }, [activeConversation, user]);

  // Request notification permission
  useEffect(() => {
    if (Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }, []);

  // Search users
  useEffect(() => {
    if (!searchQuery) {
      setUsers([]);
      setIsSearching(false);
      return;
    }
    
    setIsSearching(true);
    
    const fetchUsers = async () => {
      try {
        const qLower = searchQuery.toLowerCase();
        
        // 1. Primary search by lowercase index
        const qIndex = query(
          collection(db, 'users'),
          where('usernameLower', '>=', qLower),
          where('usernameLower', '<=', qLower + '\uf8ff'),
          limit(20)
        );
        
        const snapshot = await getDocs(qIndex);
        let searchResults = snapshot.docs.map(d => ({ userId: d.id, ...d.data() } as UserProfile));
        
        // 2. Fallback for legacy users (case sensitive prefix) if results are low
        if (searchResults.length < 5) {
          const qLegacy = query(
            collection(db, 'users'),
            where('username', '>=', searchQuery),
            where('username', '<=', searchQuery + '\uf8ff'),
            limit(20)
          );
          const legacySnap = await getDocs(qLegacy);
          const legacyResults = legacySnap.docs.map(d => ({ userId: d.id, ...d.data() } as UserProfile));
          
          // Merge and avoid duplicates
          const existingIds = new Set(searchResults.map(u => u.userId));
          legacyResults.forEach(u => {
            if (!existingIds.has(u.userId)) {
              searchResults.push(u);
              existingIds.add(u.userId);
            }
          });
        }
        
        setUsers(searchResults.filter(u => u.userId !== user?.uid));
      } catch (err) {
        console.error("Search failed:", err);
      } finally {
        setIsSearching(false);
      }
    };

    const delayDebounceFn = setTimeout(() => {
      fetchUsers();
    }, 1000);

    return () => clearTimeout(delayDebounceFn);
  }, [searchQuery, user]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !activeConversation || !user) return;

    const isGlobalOwner = user.email?.toLowerCase() === 'alikhan87982882@gmail.com';
    const isCommunityAdmin = activeConversation.admins?.includes(user.uid);
    // Communities only allow creators/admins to send messages (unless global owner)
    if (activeConversation.isCommunity && activeConversation.creatorId !== user.uid && !isGlobalOwner && !isCommunityAdmin) {
      alert("Only the community creator can post in this broadcast channel.");
      return;
    }

    const textToSubmit = inputText;
    setInputText('');
    setShowEmojiPicker(false);

    const messageData = {
      senderId: user.uid,
      senderName: profile?.username || 'User',
      isOwner: isGlobalOwner,
      text: textToSubmit,
      timestamp: serverTimestamp(),
      type: 'text',
      status: 'sent'
    };

    try {
      await addDoc(collection(db, 'conversations', activeConversation.id, 'messages'), messageData);
      await updateDoc(doc(db, 'conversations', activeConversation.id), {
        lastMessage: textToSubmit,
        lastMessageTime: serverTimestamp(),
        [`typing.${user.uid}`]: false
      });

      // Dedicated AI Conversation Logic
      if (activeConversation.id.startsWith('ai_')) {
        setIsAiLoading(true);
        const botResponse = await getChatBotResponse(textToSubmit);
        await addDoc(collection(db, 'conversations', activeConversation.id, 'messages'), {
          senderId: 'BOT_UID',
          text: botResponse,
          timestamp: serverTimestamp(),
          type: 'text',
          status: 'sent'
        });
        await updateDoc(doc(db, 'conversations', activeConversation.id), {
          lastMessage: botResponse,
          lastMessageTime: serverTimestamp()
        });
        setIsAiLoading(false);
      }
      // Simple Chatbot logic if enabled for group chats (@bot)
      else if (adminSettings?.chatbotEnabled && textToSubmit.toLowerCase().includes('@bot')) {
        const botResponse = await getChatBotResponse(textToSubmit.replace('@bot', '').trim());
        await addDoc(collection(db, 'conversations', activeConversation.id, 'messages'), {
          senderId: 'BOT_UID',
          text: `[Nindora Bot]: ${botResponse}`,
          timestamp: serverTimestamp(),
          type: 'text',
          status: 'sent'
        });
      }
    } catch (err) {
      console.error("Message send failed", err);
      handleFirestoreError(err, OperationType.WRITE, `conversations/${activeConversation.id}/messages`);
    }
  };

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeConversation || !user) return;

    if (adminSettings?.imageSendingEnabled === false) {
      alert("Image sending is currently disabled by administrator.");
      return;
    }

    const isGlobalOwner = user.email?.toLowerCase() === 'alikhan87982882@gmail.com';
    const isCommunityAdmin = activeConversation.admins?.includes(user.uid);
    if (activeConversation.isCommunity && activeConversation.creatorId !== user.uid && !isGlobalOwner && !isCommunityAdmin) {
      alert("Only the community creator can post in this broadcast channel.");
      return;
    }

    // Convert to base64 for simplicity in this environment
    const reader = new FileReader();
    
    // Check file size (Firestore document limit 1MB)
    // Base64 adds ~33% overhead, so 600KB -> ~800KB
    if (file.size > 600000) {
      alert("Image is too large. Please select an image under 600KB.");
      return;
    }

    const targetConvoId = activeConversation.id;

    reader.onload = async (event) => {
      const base64Image = event.target?.result as string;
      
      const messageData = {
        senderId: user.uid,
        senderName: profile?.username || 'User',
        isOwner: isGlobalOwner,
        text: '📷 Image Attachment',
        imageUrl: base64Image,
        timestamp: serverTimestamp(),
        type: 'image',
        status: 'sent'
      };

      try {
        await addDoc(collection(db, 'conversations', targetConvoId, 'messages'), messageData);
        await updateDoc(doc(db, 'conversations', targetConvoId), {
          lastMessage: '📷 Image',
          lastMessageTime: serverTimestamp()
        });
      } catch (err) {
        console.error("Image send failed", err);
        handleFirestoreError(err, OperationType.WRITE, `conversations/${targetConvoId}/messages`);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleProtectedAction = async (targetUser: UserProfile, action: 'kick' | 'block' | 'ignore') => {
    if (!user || !profile) return false;
    
    // Check if user is banned
    if (profile.isBanned && profile.banUntil && profile.banUntil.toDate() > new Date()) {
      alert(`You are banned until ${profile.banUntil.toDate().toLocaleString()} for misconduct.`);
      return false;
    }

    if (targetUser.email?.toLowerCase() === 'alikhan87982882@gmail.com' && user.uid !== targetUser.userId) {
      const currentStrikes = profile.strikesCount || 0;
      const newStrikes = currentStrikes + 1;
      
      if (newStrikes >= 2) {
        const banDate = new Date();
        banDate.setDate(banDate.getDate() + 4);
        
        await updateDoc(doc(db, 'users', user.uid), {
          strikesCount: newStrikes,
          isBanned: true,
          banUntil: banDate
        });
        alert("CRITICAL WARNING: You attempted to target a protected operative again. You are now BANNED for 4 days.");
        auth.signOut();
        return false;
      } else {
        await updateDoc(doc(db, 'users', user.uid), {
          strikesCount: newStrikes
        });
        alert("WARNING: Targeting this operative is strictly prohibited. Future attempts will result in an immediate 4-day ban.");
        return false;
      }
    }
    return true;
  };

  const followCommunity = async (convoId: string) => {
    if (!user) return;
    try {
      const convoRef = doc(db, 'conversations', convoId);
      const convoSnap = await getDoc(convoRef);
      if (convoSnap.exists()) {
        const data = convoSnap.data() as Conversation;
        const followerList = data.followerList || [];
        
        if (followerList.includes(user.uid)) {
          // Unfollow
          await updateDoc(convoRef, {
            followerList: followerList.filter(id => id !== user.uid),
            followerCount: increment(-1)
          });
        } else {
          // Follow
          await updateDoc(convoRef, {
            followerList: arrayUnion(user.uid),
            followerCount: increment(1)
          });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `conversations/${convoId}`);
    }
  };

  const kickMember = async (convoId: string, memberId: string) => {
    try {
      // Always fetch target data to ensure protected operative check works
      const targetDoc = await getDoc(doc(db, 'users', memberId));
      if (targetDoc.exists()) {
        const targetData = targetDoc.data() as UserProfile;
        if (!(await handleProtectedAction(targetData, 'kick'))) return;
      }

      const convoRef = doc(db, 'conversations', convoId);
      const convoSnap = await getDoc(convoRef);
      if (convoSnap.exists()) {
        const data = convoSnap.data();
        const newParticipants = data.participants.filter((p: string) => p !== memberId);
        await updateDoc(convoRef, {
          participants: newParticipants,
          memberCount: increment(-1)
        });
        await addDoc(collection(db, 'conversations', convoId, 'messages'), {
          senderId: 'SYSTEM',
          text: `A member was removed from the group.`,
          timestamp: serverTimestamp(),
          type: 'text'
        });
        if (activeConversation?.id === convoId) {
          setActiveConversation({ ...activeConversation, participants: newParticipants } as any);
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `conversations/${convoId}`);
    }
  };

  const startCall = async (type: 'voice' | 'video') => {
    if (!activeConversation || !user) return;
    
    const roomName = `nindora_${activeConversation.id.replace(/[^a-zA-Z0-9]/g, '')}_${Date.now()}`;
    
    // Send a message to the chat
    const messageData = {
      senderId: user.uid,
      senderName: profile?.username || 'User',
      text: `📞 Started a ${type} call. Click below to join!`,
      timestamp: serverTimestamp(),
      type: 'call',
      callType: type,
      callRoom: roomName,
      status: 'sent'
    };

    try {
      await addDoc(collection(db, 'conversations', activeConversation.id, 'messages'), messageData);
      await updateDoc(doc(db, 'conversations', activeConversation.id), {
        lastMessage: `📞 ${type === 'voice' ? 'Voice' : 'Video'} Call`,
        lastMessageTime: serverTimestamp()
      });
      setActiveCall({ roomName, type });
    } catch (err) {
      console.error("Failed to start call", err);
      alert("Operative error: Could not establish communication uplink.");
    }
  };

  const addFriend = async (targetUser: UserProfile) => {
    if (!user) return;
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        friends: arrayUnion(targetUser.userId)
      });
      alert(`Added ${targetUser.username} to your friend network.`);
      // Force profile update if needed or rely on AuthContext if it watches profile
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
    }
  };

  const toggleBlockUser = async (targetUser: UserProfile) => {
    if (!user) return;
    if (!(await handleProtectedAction(targetUser, 'block'))) return;

    try {
      const userRef = doc(db, 'users', user.uid);
      const isBlocked = profile?.blockedUsers?.includes(targetUser.userId);
      
      if (isBlocked) {
        await updateDoc(userRef, {
          blockedUsers: profile?.blockedUsers?.filter(id => id !== targetUser.userId)
        });
        alert(`${targetUser.username} has been unblocked.`);
      } else {
        await updateDoc(userRef, {
          blockedUsers: arrayUnion(targetUser.userId)
        });
        // Close active conversation if it's with this user
        if (activeConversation && !activeConversation.isGroup && activeConversation.participants.includes(targetUser.userId)) {
          setActiveConversation(null);
        }
        alert(`${targetUser.username} has been blocked.`);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
    }
  };

  const deleteCommunity = async (convoId: string) => {
    if (!user || user.email?.toLowerCase() !== 'alikhan87982882@gmail.com' && activeConversation?.creatorId !== user.uid) return;
    if (!window.confirm("CRITICAL: Are you sure you want to permanently decommission this community? All data will be lost.")) return;

    try {
      await deleteDoc(doc(db, 'conversations', convoId));
      setActiveConversation(null);
      alert("Community successfully decommissioned.");
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `conversations/${convoId}`);
    }
  };

  const updateCommunity = async (convoId: string) => {
    if (!user || user.email?.toLowerCase() !== 'alikhan87982882@gmail.com' && activeConversation?.creatorId !== user.uid) return;
    try {
      await updateDoc(doc(db, 'conversations', convoId), {
        name: editCommunityName,
        description: editCommunityDescription
      });
      setShowCommunitySettingsModal(false);
      alert("Community parameters updated.");
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `conversations/${convoId}`);
    }
  };

  const promoteToCommunityAdmin = async (convoId: string, memberId: string) => {
    if (!user || user.email?.toLowerCase() !== 'alikhan87982882@gmail.com' && activeConversation?.creatorId !== user.uid) return;
    try {
      await updateDoc(doc(db, 'conversations', convoId), {
        admins: arrayUnion(memberId)
      });
      alert("Operative promoted to Community Admin.");
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `conversations/${convoId}`);
    }
  };

  const startConversation = async (otherUser: UserProfile) => {
    const existing = conversations.find(c => c.participants.includes(otherUser.userId));
    if (existing) {
      setActiveConversation(existing);
      setShowAddFriendModal(false);
      setShowUserSearch(false);
      setSearchQuery('');
    } else {
      const convoId = [user!.uid, otherUser.userId].sort().join('_');
      const convoData: Conversation = {
        id: convoId,
        participants: [user!.uid, otherUser.userId],
        lastMessage: '',
        lastMessageTime: serverTimestamp(),
        typing: { [user!.uid]: false, [otherUser.userId]: false }
      };
      try {
        await setDoc(doc(db, 'conversations', convoId), convoData);
        setActiveConversation(convoData);
        setShowAddFriendModal(false);
        setShowUserSearch(false);
        setSearchQuery('');
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `conversations/${convoId}`);
      }
    }
  };

  const getOtherParticipant = (convo: Conversation) => {
    if (convo.id.startsWith('ai_')) {
      return { 
        userId: 'BOT_UID', 
        username: 'Nindora AI', 
        onlineStatus: true,
        profilePicture: null
      };
    }
    const otherId = convo.participants.find(p => p !== user?.uid);
    return users.find(u => u.userId === otherId) || { userId: otherId, username: 'User', onlineStatus: false };
  };

  const startAiConversation = async () => {
    if (!user) return;
    const aiConvoId = `ai_${user.uid}`;
    const existing = conversations.find(c => c.id === aiConvoId);
    
    if (existing) {
      setActiveConversation(existing);
    } else {
      const convoData: Conversation = {
        id: aiConvoId,
        participants: [user.uid, 'BOT_UID'],
        lastMessage: 'Hello! I am your AI assistant. How can I help you today?',
        lastMessageTime: serverTimestamp(),
        typing: { [user.uid]: false, 'BOT_UID': false }
      };
      
      try {
        await setDoc(doc(db, 'conversations', aiConvoId), convoData);
        // Add initial greeting
        await addDoc(collection(db, 'conversations', aiConvoId, 'messages'), {
          senderId: 'BOT_UID',
          text: 'Hello! I am Nindora AI, your personal assistant. Type anything to get started!',
          timestamp: serverTimestamp(),
          type: 'text'
        });
        setActiveConversation(convoData);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `conversations/${aiConvoId}`);
      }
    }
  };

  const createGroup = async (isCommunity: boolean = false) => {
    if (!user || !newGroupName.trim()) return;
    const convoId = `group_${Date.now()}`;
    const convoData: Conversation = {
      id: convoId,
      participants: [user.uid],
      name: newGroupName,
      description: newGroupDescription,
      creatorId: user.uid,
      isGroup: true,
      isCommunity: isCommunity,
      lastMessage: isCommunity ? `Welcome to ${newGroupName}!` : `Welcome to your new group!`,
      lastMessageTime: serverTimestamp(),
      typing: { [user.uid]: false },
      memberCount: 1,
      followerCount: 0,
      followerList: [],
      admins: [user.uid]
    };

    try {
      await setDoc(doc(db, 'conversations', convoId), convoData);
      await addDoc(collection(db, 'conversations', convoId, 'messages'), {
        senderId: 'SYSTEM',
        text: isCommunity ? `${profile?.username} created this community.` : `${profile?.username} created this group.`,
        timestamp: serverTimestamp(),
        type: 'text'
      });
      setActiveConversation(convoData);
      setShowCreateGroupModal(false);
      setNewGroupName('');
      setNewGroupDescription('');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `conversations/${convoId}`);
    }
  };

  const joinGroup = async (groupId: string) => {
    if (!user) return;
    try {
      const docRef = doc(db, 'conversations', groupId);
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        const data = docSnap.data() as Conversation;
        if (!data.participants.includes(user.uid)) {
          await updateDoc(docRef, {
            participants: arrayUnion(user.uid),
            memberCount: increment(1)
          });
          setActiveConversation({ ...data, id: docSnap.id, participants: [...data.participants, user.uid] } as Conversation);
        } else {
          setActiveConversation({ ...data, id: docSnap.id } as Conversation);
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `conversations/${groupId}`);
    }
  };

  // Real-time status for other users in active conversation
  const [activeOtherUser, setActiveOtherUser] = useState<UserProfile | null>(null);
  useEffect(() => {
    if (!activeConversation || !user || activeConversation.isGroup || activeConversation.isCommunity) {
      setActiveOtherUser(null);
      return;
    }
    const otherId = activeConversation.participants.find(p => p !== user.uid);
    if (!otherId) return;
    const unsubscribe = onSnapshot(doc(db, 'users', otherId), (docSnap) => {
      if (docSnap.exists()) {
        setActiveOtherUser(docSnap.data() as UserProfile);
      }
    });
    return () => unsubscribe();
  }, [activeConversation, user]);

  return (
    <div className="h-screen flex bg-white dark:bg-brand-deep overflow-hidden font-sans text-gray-900 dark:text-slate-200">
      {/* Sidebar */}
      <div className={`${activeConversation ? 'hidden lg:flex' : 'flex'} w-full lg:max-w-[400px] flex-col border-r border-gray-200 dark:border-slate-700/50 bg-gray-50 dark:bg-brand-surface`}>
        <div className="p-4 flex items-center justify-between border-b border-gray-200 dark:border-slate-700/50">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-full bg-blue-600 flex items-center justify-center text-white text-lg font-bold shadow-lg">
              {profile?.username?.[0]?.toUpperCase()}
            </div>
            <div>
              <h2 className="text-sm font-semibold dark:text-white">{profile?.username}</h2>
              <div className="flex items-center gap-1">
                <div className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse"></div>
                <p className="text-[10px] text-blue-400 font-medium uppercase tracking-wider">Online</p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 text-slate-400">
            {profile?.isAdmin && (
              <button onClick={() => navigate('/admin')} className="p-2 hover:bg-gray-200 dark:hover:bg-slate-700/50 rounded-full transition-all hover:text-white">
                <Shield size={20} />
              </button>
            )}
            <button onClick={() => navigate('/settings')} className="p-2 hover:bg-gray-200 dark:hover:bg-slate-700/50 rounded-full transition-all hover:text-white">
              <Settings size={20} />
            </button>
            <button 
              onClick={() => {
                setShowAddFriendModal(true);
                setSearchQuery('');
              }} 
              className="group flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-2xl transition-all shadow-lg shadow-blue-600/30 active:scale-95"
              title="Add Person"
            >
              <Plus size={20} strokeWidth={3} className="transition-transform group-hover:rotate-90" />
              <span className="text-[11px] font-bold uppercase tracking-widest hidden sm:block">Add Friend</span>
            </button>
            <button onClick={() => auth.signOut()} className="p-2 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400 rounded-full transition-all">
              <LogOut size={20} />
            </button>
          </div>
        </div>

        <div className="p-4">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 text-slate-500" size={18} />
            <input
              type="text"
              placeholder="Search messages..."
              className="w-full pl-10 pr-4 py-2 bg-gray-100 dark:bg-brand-deep border border-transparent dark:border-slate-700/50 rounded-xl text-sm outline-none focus:ring-1 focus:ring-blue-500/50 focus:border-blue-500/50 dark:text-slate-200 transition-all"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setShowUserSearch(true);
              }}
            />
          </div>
        </div>

        {/* Tabs */}
        <div className="px-4 pb-2 flex gap-4 text-xs font-bold uppercase tracking-widest border-b border-gray-200 dark:border-slate-700/50">
          <button 
            onClick={() => setActiveTab('chats')}
            className={`pb-2 transition-all ${activeTab === 'chats' ? 'text-blue-500 border-b-2 border-blue-500' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
          >
            Chats
          </button>
          <button 
            onClick={() => setActiveTab('communities')}
            className={`pb-2 transition-all ${activeTab === 'communities' ? 'text-blue-500 border-b-2 border-blue-500' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
          >
            Communities
          </button>
        </div>

        <div className="p-2 border-b border-gray-200 dark:border-slate-700/50">
          {activeTab === 'chats' ? (
            <button
              onClick={() => window.open('https://gemini.google.com', '_blank')}
              className="w-full p-4 flex items-center gap-3 rounded-xl transition-all hover:bg-purple-50 dark:hover:bg-purple-900/10 group"
            >
              <div className="h-12 w-12 rounded-full bg-purple-600 flex items-center justify-center text-white shadow-lg flex-shrink-0 group-hover:scale-105 transition-transform">
                <Bot size={24} />
              </div>
              <div className="flex-1 text-left min-w-0">
                <div className="flex justify-between items-baseline mb-0.5">
                  <h4 className="text-sm font-bold text-purple-600 dark:text-purple-400 truncate">Google AI</h4>
                  <div className="h-2 w-2 bg-green-500 rounded-full animate-pulse shadow-[0_0_8px_rgba(34,197,94,0.5)]"></div>
                </div>
                <p className="text-xs text-slate-500 truncate font-medium flex items-center gap-1">
                  Open Gemini Web <ExternalLink size={10} />
                </p>
              </div>
            </button>
          ) : (
            <button
              onClick={() => setShowCreateGroupModal(true)}
              className="w-full p-4 flex items-center gap-3 rounded-xl transition-all bg-green-600/10 border-l-4 border-green-500 hover:bg-green-600/20 group"
            >
              <div className="h-12 w-12 rounded-full bg-green-600 flex items-center justify-center text-white shadow-lg flex-shrink-0 group-hover:scale-110 transition-transform">
                <Users size={24} />
              </div>
              <div className="flex-1 text-left min-w-0">
                <h4 className="text-sm font-bold text-green-600 dark:text-green-400 truncate">Create Community</h4>
                <p className="text-xs text-slate-500 truncate font-medium">Start your own public space</p>
              </div>
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto">
          {activeTab === 'chats' ? (
            <>
              {showUserSearch && users.length > 0 ? (
                <div className="p-2">
                  <h3 className="px-3 py-2 text-[10px] font-bold text-slate-500 uppercase tracking-widest">Find Friends</h3>
                  {users.map((u, i) => (
                    <div
                      key={`${u.userId}-${i}`}
                      className="w-full p-3 flex items-center gap-3 hover:bg-gray-100 dark:hover:bg-slate-700/20 rounded-xl transition-all border-b border-transparent dark:border-slate-700/10 cursor-pointer"
                      onClick={() => startConversation(u)}
                    >
                      <div className="relative">
                        <div 
                          onClick={(e) => { e.stopPropagation(); setSelectedProfile(u); }}
                          className="h-12 w-12 rounded-full bg-zinc-200 dark:bg-slate-700 flex items-center justify-center overflow-hidden border border-slate-600/30 cursor-pointer hover:scale-105 transition-transform"
                        >
                          {u.profilePicture ? <img src={u.profilePicture} className="h-full w-full object-cover" /> : <User className="text-slate-400" />}
                        </div>
                        {u.onlineStatus && u.showOnlineStatus !== false && <div className="absolute bottom-0 right-0 h-3 w-3 bg-green-500 border-2 border-white dark:border-[#1e293b] rounded-full" />}
                      </div>
                      <div className="flex-1 text-left min-w-0">
                        <h4 className="text-sm font-semibold dark:text-white truncate">{u.username || u.email?.split('@')[0] || 'Operative'}</h4>
                        <p className="text-xs text-slate-500 truncate">{u.email}</p>
                      </div>
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          addFriend(u);
                        }}
                        className={`${profile?.friends?.includes(u.userId) ? 'bg-slate-500/10 text-slate-500 border-none' : 'bg-blue-600 text-white shadow-lg shadow-blue-600/20'} p-2 px-3 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all active:scale-95`}
                      >
                        {profile?.friends?.includes(u.userId) ? 'Friends' : 'Add'}
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-2">
                  <h3 className="px-3 py-2 text-[10px] font-bold text-slate-500 uppercase tracking-widest">Recent Chats</h3>
                  {conversations
                    .filter(c => !c.isCommunity)
                    .filter(c => {
                      if (c.isGroup) return true;
                      // Hide private chats with blocked users
                      const otherId = c.participants.find(p => p !== user?.uid);
                      return !profile?.blockedUsers?.includes(otherId || '');
                    })
                    .map((convo, i) => {
                    const other = getOtherParticipant(convo);
                    const isActive = activeConversation?.id === convo.id;
                    return (
                      <button
                        key={`${convo.id}-${i}`}
                        onClick={() => {
                          if (convo.id.startsWith('ai_')) {
                            window.open('https://gemini.google.com', '_blank');
                          } else {
                            setActiveConversation(convo);
                            setShowUserSearch(false);
                          }
                        }}
                        className={`w-full p-4 flex items-center gap-3 rounded-xl transition-all mb-1 ${isActive ? 'bg-slate-100 dark:bg-slate-700/40 border-l-4 border-blue-500 shadow-sm' : 'hover:bg-gray-100 dark:hover:bg-slate-700/20'}`}
                      >
                        <div className="relative flex-shrink-0">
                          <div 
                            onClick={(e) => {
                              if (convo.id.startsWith('ai_')) return;
                              e.stopPropagation();
                              setSelectedProfile(other as UserProfile);
                            }}
                            className={`h-12 w-12 rounded-full flex items-center justify-center overflow-hidden border border-slate-600/20 transition-transform active:scale-95 cursor-pointer ${convo.id.startsWith('ai_') ? 'bg-purple-600 text-white' : 'bg-slate-200 dark:bg-slate-700'}`}
                          >
                            {convo.id.startsWith('ai_') ? <Bot size={24} /> : convo.isGroup ? <Users size={24} className="text-blue-500" /> : (other as UserProfile).profilePicture ? <img src={(other as UserProfile).profilePicture} className="h-full w-full object-cover" /> : <User className="text-slate-400" />}
                          </div>
                          {!convo.isGroup && convo.participants.some(p => p !== user?.uid) && <ChatStatus userId={convo.participants.find(p => p !== user?.uid)!} />}
                        </div>
                        <div className="flex-1 text-left min-w-0">
                          <div className="flex justify-between items-baseline mb-0.5">
                            <h4 className="text-sm font-semibold dark:text-white truncate">
                              {convo.isGroup ? (convo.name || 'Unnamed Group') : (other as UserProfile).username}
                            </h4>
                            <span className="text-[10px] text-slate-500 whitespace-nowrap ml-2">
                              {convo.lastMessageTime ? formatDistanceToNow(convo.lastMessageTime.toDate()) : ''}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 truncate tracking-tight">{convo.lastMessage || 'Start a conversation'}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="p-2">
              <h3 className="px-3 py-2 text-[10px] font-bold text-slate-500 uppercase tracking-widest">Public Communities</h3>
              {conversations.filter(c => c.isCommunity).map((convo, i) => (
                <button
                  key={`${convo.id}-${i}`}
                  onClick={() => {
                    setActiveConversation(convo);
                    if (!convo.participants.includes(user!.uid)) {
                      joinGroup(convo.id);
                    }
                  }}
                  className={`w-full p-4 flex items-center gap-3 rounded-xl transition-all mb-1 ${activeConversation?.id === convo.id ? 'bg-green-600/10 border-l-4 border-green-500 shadow-sm' : 'hover:bg-gray-100 dark:hover:bg-slate-700/20'}`}
                >
                  <div className="h-12 w-12 rounded-full bg-green-600 flex items-center justify-center text-white shadow-lg flex-shrink-0">
                    <Users size={24} />
                  </div>
                  <div className="flex-1 text-left min-w-0">
                    <div className="flex justify-between items-baseline mb-0.5">
                      <h4 className="text-sm font-bold dark:text-white truncate flex items-center gap-1">
                        {convo.name}
                        {((convo.followerCount || 0) >= 100000) && (
                          <Shield size={14} className="text-blue-500 fill-blue-500" />
                        )}
                      </h4>
                      <span className="text-[10px] text-green-500 font-bold uppercase tracking-widest">{convo.memberCount || 1} members</span>
                    </div>
                    <p className="text-xs text-slate-500 truncate font-medium">{convo.description || 'Public community space'}</p>
                    <p className="text-[10px] text-slate-400 mt-1">{convo.followerCount || 0} followers</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Chat Window */}
      <div className={`${activeConversation ? 'flex' : 'hidden lg:flex'} flex-1 flex-col relative bg-white dark:bg-brand-deep`}>
        {activeConversation ? (
          <>
            {/* Chat header */}
            <div className="h-16 px-6 border-b border-gray-200 dark:border-slate-700/50 flex items-center justify-between bg-white/80 dark:bg-brand-surface backdrop-blur-md sticky top-0 z-10 shadow-sm">
              <div className="flex items-center gap-4">
                <button 
                  onClick={() => setActiveConversation(null)}
                  className="p-2 -ml-2 rounded-full hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors lg:hidden"
                >
                  <ChevronLeft size={20} />
                </button>
                <button 
                  onClick={() => activeOtherUser && setSelectedProfile(activeOtherUser)}
                  className="relative group transition-transform active:scale-95"
                >
                  <div className={`h-10 w-10 rounded-full ${activeConversation.id.startsWith('ai_') ? 'bg-purple-600' : 'bg-slate-100 dark:bg-slate-700'} flex items-center justify-center overflow-hidden border border-slate-600/20`}>
                    {activeConversation.id.startsWith('ai_') ? <Bot size={20} className="text-white" /> : (activeConversation.isGroup || activeConversation.isCommunity) ? <Users size={20} className={activeConversation.isCommunity ? 'text-green-500' : 'text-blue-500'} /> : activeOtherUser?.profilePicture ? <img src={activeOtherUser.profilePicture} className="h-full w-full object-cover" /> : <User className="text-slate-400" />}
                  </div>
                  {(activeConversation.id.startsWith('ai_') || (activeOtherUser?.onlineStatus && activeOtherUser.showOnlineStatus !== false)) && <div className="absolute bottom-0 right-0 h-2.5 w-2.5 bg-green-400 border-2 border-white dark:border-brand-deep rounded-full" />}
                </button>
                <div 
                   onClick={() => !activeConversation.isGroup && activeOtherUser && setSelectedProfile(activeOtherUser)}
                   className={!activeConversation.isGroup ? 'cursor-pointer flex flex-col' : 'flex flex-col'}
                >
                  <h3 className="text-sm font-bold dark:text-white leading-none mb-1 flex items-center gap-1">
                    {activeConversation.id.startsWith('ai_') 
                      ? 'Nindora AI' 
                      : (activeConversation.isGroup ? activeConversation.name : activeOtherUser?.username)}
                    {activeConversation.isCommunity && (activeConversation.followerCount || 0) >= 100000 && (
                      <Shield size={14} className="text-blue-500 fill-blue-500" />
                    )}
                  </h3>
                  <div className="flex items-center gap-1">
                    {activeConversation.isGroup ? (
                      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                        {activeConversation.isCommunity ? 'Public Community' : 'Private Group'} • {activeConversation.memberCount || activeConversation.participants.length} members • {activeConversation.followerCount || 0} followers
                      </p>
                    ) : (
                      <>
                        {otherUserTyping || isAiLoading ? (
                          <p className="text-[10px] text-blue-400 font-medium animate-pulse">{isAiLoading ? 'thinking...' : 'typing...'}</p>
                        ) : (
                          <p className={`text-[10px] font-medium uppercase tracking-wider ${activeConversation.id.startsWith('ai_') || (activeOtherUser?.onlineStatus && activeOtherUser.showOnlineStatus !== false) ? 'text-green-400' : 'text-slate-500'}`}>
                            {activeConversation.id.startsWith('ai_') ? 'Always available' : (activeOtherUser?.onlineStatus && activeOtherUser.showOnlineStatus !== false ? 'Active now' : (activeOtherUser?.showOnlineStatus !== false && activeOtherUser?.lastSeen) ? `Last seen ${formatDistanceToNow(activeOtherUser.lastSeen.toDate())} ago` : 'Offline')}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-4 text-slate-400">
                {activeConversation.isCommunity && (
                  <button 
                    onClick={() => followCommunity(activeConversation.id)}
                    className={`px-4 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest transition-all active:scale-95 ${activeConversation.followerList?.includes(user?.uid || '') ? 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-200' : 'bg-blue-600 text-white shadow-lg shadow-blue-600/20'}`}
                  >
                    {activeConversation.followerList?.includes(user?.uid || '') ? 'Following' : 'Follow'}
                  </button>
                )}
                {activeConversation.isGroup && (
                  <button 
                    onClick={() => {
                      const link = `${window.location.origin}?join=${activeConversation.id}`;
                      navigator.clipboard.writeText(link);
                      alert("Invite link copied to clipboard!");
                    }}
                    className="p-2 hover:text-blue-400 transition-colors"
                    title="Copy Invite Link"
                  >
                    <Link size={18} />
                  </button>
                )}
                {!activeConversation.id.startsWith('ai_') && (
                  <>
                    <button 
                      onClick={() => startCall('voice')}
                      className="p-2 hover:text-green-500 transition-colors"
                      title="Voice Call"
                    >
                      <Phone size={18} />
                    </button>
                    <button 
                      onClick={() => startCall('video')}
                      className="p-2 hover:text-blue-500 transition-colors"
                      title="Video Call"
                    >
                      <Video size={20} />
                    </button>
                  </>
                )}
                <button className="p-2 hover:text-blue-400 transition-colors"><Search size={18} /></button>
                <button 
                  onClick={() => {
                    if (activeConversation.isGroup) {
                      if (activeConversation.isCommunity && (activeConversation.creatorId === user?.uid || user?.email?.toLowerCase() === 'alikhan87982882@gmail.com')) {
                        setEditCommunityName(activeConversation.name || '');
                        setEditCommunityDescription(activeConversation.description || '');
                        setShowCommunitySettingsModal(true);
                      } else {
                        setShowGroupMembersModal(true);
                      }
                    }
                  }}
                  className="p-2 hover:text-white transition-colors"
                >
                  <MoreVertical size={18} />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-gray-50 dark:bg-brand-deep relative">
              <div className="absolute inset-0 opacity-[0.03] pointer-events-none" style={{ backgroundImage: 'radial-gradient(#64748b 0.5px, transparent 0.5px)', backgroundSize: '20px 20px' }}></div>
              
      {messages
        .filter(msg => !profile?.blockedUsers?.includes(msg.senderId))
        .map((msg, i) => {
        const isMine = msg.senderId === user?.uid;
        const isBot = msg.senderId === 'BOT_UID';
        const isSystem = msg.senderId === 'SYSTEM';
        
        const messageKey = `${msg.id}-${i}`;

        if (isSystem) {
          return (
            <div key={messageKey} className="flex justify-center my-4">
              <div className="bg-slate-100 dark:bg-slate-800/50 px-4 py-1 rounded-full border border-slate-200 dark:border-slate-700/50">
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">{msg.text}</p>
              </div>
            </div>
          );
        }

        return (
          <div key={messageKey} className={`flex items-end gap-3 ${isMine ? 'justify-end' : 'justify-start'}`}>
            {!isMine && (
              <button 
                onClick={async () => {
                  if (isBot) return;
                  try {
                    const userSnap = await getDoc(doc(db, 'users', msg.senderId));
                    if (userSnap.exists()) setSelectedProfile(userSnap.data() as UserProfile);
                  } catch (err) {
                    console.error("View profile error", err);
                  }
                }}
                className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 flex-shrink-0 overflow-hidden border border-slate-600/20 hover:scale-110 transition-transform"
              >
                {isBot ? <div className="h-full w-full bg-purple-600 flex items-center justify-center text-white"><Bot size={16} /></div> : activeOtherUser?.profilePicture ? <img src={activeOtherUser.profilePicture} className="h-full w-full object-cover" /> : <User className="text-slate-400 p-1" />}
              </button>
            )}
            <div className={`max-w-[70%] group relative px-4 py-2.5 rounded-2xl shadow-lg ${isMine ? 'bg-blue-600 text-white rounded-br-none' : isBot ? 'bg-purple-600 text-white rounded-bl-none' : 'bg-white dark:bg-slate-800 dark:text-slate-200 border dark:border-slate-700/50 rounded-bl-none'}`}>
              {(activeConversation.isGroup || msg.isOwner) && !isBot && !isSystem && (
                <button 
                  onClick={async () => {
                    if (isMine && !msg.isOwner) return; // Don't view self unless it's to trigger something
                    try {
                      const userSnap = await getDoc(doc(db, 'users', msg.senderId));
                      if (userSnap.exists()) setSelectedProfile(userSnap.data() as UserProfile);
                    } catch (err) {
                      console.error("View profile error", err);
                    }
                  }}
                  className="text-[10px] font-bold text-blue-500 mb-1 hover:underline text-left flex items-center gap-1.5"
                >
                  {msg.senderName || 'Member'}
                  {msg.isOwner && (
                    <span className="bg-gradient-to-r from-amber-400 to-orange-500 text-white px-2 py-0.5 rounded-full text-[8px] tracking-widest flex items-center gap-1 shadow-sm">
                      <Shield size={8} /> OWNER
                    </span>
                  )}
                  {activeConversation.admins?.includes(msg.senderId) && !msg.isOwner && (
                    <span className="bg-blue-500 text-white px-2 py-0.5 rounded-full text-[8px] tracking-widest flex items-center gap-1 shadow-sm">
                      <Shield size={8} /> ADMIN
                    </span>
                  )}
                </button>
              )}
              {msg.type === 'image' ? (
                <div className="mt-1 flex flex-col gap-2">
                  <div className="rounded-xl overflow-hidden cursor-pointer hover:opacity-90 transition-opacity" onClick={() => window.open(msg.imageUrl, '_blank')}>
                    <img src={msg.imageUrl} alt="Message attachment" className="max-w-full h-auto max-h-[300px] object-cover" />
                  </div>
                  <a 
                    href={msg.imageUrl} 
                    download={`image_${msg.id}.png`}
                    className={`text-[10px] flex items-center gap-1 font-bold uppercase tracking-widest py-1 px-2 rounded-lg w-fit transition-colors ${isMine ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:opacity-80'}`}
                    onClick={(e) => {
                      if (msg.imageUrl?.startsWith('data:')) {
                        // For base64, we might need a little helper to actually trigger download
                        const link = document.createElement('a');
                        link.href = msg.imageUrl;
                        link.download = `image_${msg.id}.png`;
                        link.click();
                        e.preventDefault();
                      }
                    }}
                  >
                    <ExternalLink size={10} /> Save to Device
                  </a>
                </div>
              ) : msg.type === 'call' ? (
                <div className="mt-2 flex flex-col gap-3">
                  <div className="flex items-center gap-3 bg-black/10 dark:bg-white/5 p-3 rounded-xl border border-black/5 dark:border-white/10">
                    <div className={`p-2 rounded-full ${msg.callType === 'video' ? 'bg-blue-500 text-white' : 'bg-green-500 text-white'}`}>
                      {msg.callType === 'video' ? <Video size={18} /> : <Phone size={18} />}
                    </div>
                    <div>
                      <p className="text-xs font-bold uppercase tracking-widest">{msg.callType === 'video' ? 'Video Meeting' : 'Voice Conference'}</p>
                      <p className="text-[10px] opacity-70">Secured via Nindora Uplink</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => setActiveCall({ roomName: msg.callRoom!, type: msg.callType! })}
                    className={`w-full py-2 rounded-xl text-xs font-bold uppercase tracking-widest transition-all active:scale-95 flex items-center justify-center gap-2 ${isMine ? 'bg-white text-blue-600 hover:bg-slate-100' : 'bg-blue-600 text-white hover:bg-blue-500 shadow-lg shadow-blue-600/20'}`}
                  >
                    <ExternalLink size={14} /> Join Communication
                  </button>
                </div>
              ) : (
                <p className="text-sm leading-relaxed">{msg.text}</p>
              )}
              <span className={`text-[9px] mt-1 block ${isMine || isBot ? 'text-white/60' : 'text-slate-500'}`}>
                {msg.timestamp ? new Date(msg.timestamp.toDate()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '...'} • {isMine ? 'Read' : 'Delivered'}
              </span>
            </div>
          </div>
        );
      })}
              
              {otherUserTyping || isAiLoading ? (
                <div className="flex items-center gap-2 text-slate-500">
                  <div className="flex gap-1">
                    <div className="w-1.5 h-1.5 bg-slate-500 rounded-full animate-bounce"></div>
                    <div className="w-1.5 h-1.5 bg-slate-500 rounded-full animate-bounce [animation-delay:-0.15s]"></div>
                    <div className="w-1.5 h-1.5 bg-slate-500 rounded-full animate-bounce [animation-delay:-0.3s]"></div>
                  </div>
                  <span className="text-[10px] italic font-medium">
                    {activeConversation.id.startsWith('ai_') 
                      ? 'AI is thinking...' 
                      : activeOtherUser?.email?.toLowerCase() === 'alikhan87982882@gmail.com'
                        ? 'Owner is drafting...'
                        : `${activeOtherUser?.username} is typing...`}
                  </span>
                </div>
              ) : null}
              <div ref={scrollRef} />
            </div>

            {/* Input Footer */}
            {( !activeConversation.isCommunity || activeConversation.creatorId === user?.uid || user?.email?.toLowerCase() === 'alikhan87982882@gmail.com' || activeConversation.admins?.includes(user?.uid || '') ) ? (
              <footer className="p-4 bg-white dark:bg-brand-surface border-t border-gray-100 dark:border-slate-700/50">
                <form onSubmit={handleSendMessage} className="flex items-center gap-3 max-w-5xl mx-auto bg-gray-50 dark:bg-brand-deep border border-gray-200 dark:border-slate-700 rounded-xl px-4 py-2 focus-within:border-blue-500/50 transition-all shadow-inner">
                  <button type="button" onClick={() => setShowEmojiPicker(!showEmojiPicker)} className="text-slate-400 hover:text-blue-500 transition-colors relative">
                    <Smile size={22} />
                    {showEmojiPicker && (
                      <div className="absolute bottom-full mb-3 left-0 z-50 shadow-2xl">
                        <div className="fixed inset-0" onClick={() => setShowEmojiPicker(false)} />
                        <div className="relative">
                          <EmojiPicker 
                            onEmojiClick={(emoji) => {
                              setInputText(prev => prev + emoji.emoji);
                              setShowEmojiPicker(false);
                            }} 
                            theme={'auto' as any} 
                          />
                        </div>
                      </div>
                    )}
                  </button>
                  <button 
                    type="button" 
                    onClick={() => setInputText(prev => prev + ' @bot ')} 
                    className="text-slate-400 hover:text-purple-500 transition-colors"
                    title="Ask Nindora Bot"
                  >
                    <Bot size={22} />
                  </button>
                  <input
                    type="file"
                    className="hidden"
                    accept="image/*"
                    ref={fileInputRef}
                    onChange={handleImageSelect}
                  />
                  <button 
                    type="button" 
                    onClick={() => {
                      if (adminSettings?.imageSendingEnabled !== false) {
                        fileInputRef.current?.click();
                      }
                    }}
                    className={`text-slate-400 transition-colors ${adminSettings?.imageSendingEnabled === false ? 'opacity-20 cursor-not-allowed' : 'hover:text-blue-500'}`}
                  >
                    <ImageIcon size={22} />
                  </button>
                  <input
                    type="text"
                    placeholder="Write a message..."
                    className="flex-1 bg-transparent border-none text-sm outline-none dark:text-slate-200 placeholder-slate-500 py-2"
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                  />
                  <button
                    type="submit"
                    disabled={!inputText.trim()}
                    className="bg-blue-600 hover:bg-blue-500 p-2 text-white rounded-lg transition-all disabled:opacity-50 disabled:grayscale shadow-lg shadow-blue-600/20"
                  >
                    <Send size={18} />
                  </button>
                </form>
              </footer>
            ) : (
              <footer className="p-4 bg-gray-50 dark:bg-brand-deep/30 border-t border-gray-100 dark:border-slate-700/50 text-center">
                <p className="text-xs font-bold text-slate-500 uppercase tracking-widest flex items-center justify-center gap-2">
                  <Bot size={14} className="text-blue-500" /> Only the creator can send messages in this community
                </p>
              </footer>
            )}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-gray-50 dark:bg-brand-deep">
            <div className="w-24 h-24 bg-blue-600/10 rounded-full flex items-center justify-center text-blue-600 mb-6 border border-blue-500/20 shadow-xl shadow-blue-500/5">
              <MessageSquare size={48} />
            </div>
            <h2 className="text-2xl font-bold dark:text-white mb-2 tracking-tight">NindoraChat</h2>
            <p className="max-w-sm text-sm text-slate-400 uppercase tracking-widest text-[10px] mb-6">Connect Instantly</p>
            <p className="max-w-md text-sm text-slate-500 leading-relaxed">
              Experience the next generation of professional messaging. 
              Secure, fast, and enhanced with Nindora AI.
            </p>
            <div className="mt-12 flex gap-4">
              <div className="px-4 py-2 bg-slate-800/50 rounded-lg border border-slate-700/50 text-[10px] text-slate-500 font-bold uppercase tracking-tighter">
                E2E Encryption
              </div>
              <div className="px-4 py-2 bg-slate-800/50 rounded-lg border border-slate-700/50 text-[10px] text-slate-500 font-bold uppercase tracking-tighter">
                Server Reliable
              </div>
            </div>
          </div>
        )}
      </div>
      <AnimatePresence>
        {showCreateGroupModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => setShowCreateGroupModal(false)}
            />
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="relative w-full max-w-md bg-white dark:bg-brand-surface rounded-3xl shadow-2xl overflow-hidden border border-gray-200 dark:border-slate-700/50"
            >
              <div className="p-8">
                <h3 className="text-2xl font-bold dark:text-white mb-2">{isCommunityToggle ? 'Create Community' : 'Create Group'}</h3>
                <p className="text-sm text-slate-500 mb-6 font-medium">
                  {isCommunityToggle 
                    ? 'Build a public space for everyone to join and chat.' 
                    : 'Create a private group for your close friends.'}
                </p>
                
                <div className="space-y-4">
                  <div className="flex bg-gray-100 dark:bg-brand-deep p-1 rounded-xl mb-4">
                    <button 
                      onClick={() => setIsCommunityToggle(true)}
                      className={`flex-1 py-2 text-[10px] font-bold uppercase tracking-widest rounded-lg transition-all ${isCommunityToggle ? 'bg-white dark:bg-slate-700 shadow-sm text-blue-500' : 'text-slate-500'}`}
                    >
                      Community
                    </button>
                    <button 
                      onClick={() => setIsCommunityToggle(false)}
                      className={`flex-1 py-2 text-[10px] font-bold uppercase tracking-widest rounded-lg transition-all ${!isCommunityToggle ? 'bg-white dark:bg-slate-700 shadow-sm text-blue-500' : 'text-slate-500'}`}
                    >
                      Private Group
                    </button>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1 mb-2 block">Name</label>
                    <input
                      type="text"
                      placeholder={isCommunityToggle ? "e.g. Gamers Hangout" : "e.g. Weekend Trip"}
                      className="w-full px-5 py-4 bg-gray-50 dark:bg-brand-deep border border-gray-200 dark:border-slate-700/50 rounded-2xl text-sm outline-none focus:ring-2 focus:ring-blue-500/50 transition-all dark:text-white font-medium"
                      value={newGroupName}
                      onChange={(e) => setNewGroupName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1 mb-2 block">Description</label>
                    <input
                      type="text"
                      placeholder="What's this about?"
                      className="w-full px-5 py-4 bg-gray-50 dark:bg-brand-deep border border-gray-200 dark:border-slate-700/50 rounded-2xl text-sm outline-none focus:ring-2 focus:ring-blue-500/50 transition-all dark:text-white font-medium"
                      value={newGroupDescription}
                      onChange={(e) => setNewGroupDescription(e.target.value)}
                    />
                  </div>
                </div>

                <div className="flex gap-4 mt-8">
                  <button
                    onClick={() => setShowCreateGroupModal(false)}
                    className="flex-1 py-4 bg-gray-100 dark:bg-slate-700/30 text-slate-600 dark:text-slate-300 font-bold rounded-2xl hover:bg-gray-200 dark:hover:bg-slate-700/50 transition-all active:scale-95"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => createGroup(isCommunityToggle)}
                    className={`flex-2 py-4 text-white font-bold rounded-2xl transition-all shadow-xl active:scale-95 ${isCommunityToggle ? 'bg-green-600 hover:bg-green-500 shadow-green-600/20' : 'bg-blue-600 hover:bg-blue-500 shadow-blue-600/20'}`}
                  >
                    Launch {isCommunityToggle ? 'Community' : 'Group'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
        {showAddFriendModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => setShowAddFriendModal(false)}
            />
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="relative w-full max-w-md bg-white dark:bg-brand-surface rounded-3xl shadow-2xl overflow-hidden border border-gray-200 dark:border-slate-700/50"
            >
              <div className="p-6 border-b border-gray-100 dark:border-slate-700/50">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-bold dark:text-white">Find People</h3>
                  <button 
                    onClick={() => setShowAddFriendModal(false)}
                    className="p-1 hover:bg-gray-100 dark:hover:bg-slate-700 rounded-full transition-colors"
                  >
                    <Plus size={20} className="rotate-45" />
                  </button>
                </div>
                <div className="relative">
                  <Search className="absolute left-3 top-3 text-slate-500" size={18} />
                  <input
                    type="text"
                    placeholder="Enter username to add..."
                    autoFocus
                    className="w-full pl-10 pr-4 py-3 bg-gray-50 dark:bg-brand-deep border border-gray-200 dark:border-slate-700/50 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500/50 transition-all dark:text-white"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
              </div>
              
              <div className="max-h-[400px] overflow-y-auto p-2">
                {isSearching ? (
                  <div className="p-8 text-center text-slate-500">
                    <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
                    <p className="text-sm animate-pulse">Scanning database for "{searchQuery}"...</p>
                  </div>
                ) : users.length > 0 ? (
                  users.map((u, i) => (
                    <div
                      key={`search-modal-${u.userId}-${i}`}
                      className="w-full p-4 flex items-center gap-4 hover:bg-gray-100 dark:hover:bg-slate-700/30 rounded-2xl transition-all"
                    >
                      <div 
                        onClick={() => setSelectedProfile(u)}
                        className="h-12 w-12 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center overflow-hidden border border-slate-600/20 hover:scale-110 transition-transform cursor-pointer relative"
                      >
                        {u.profilePicture ? <img src={u.profilePicture} className="h-full w-full object-cover" /> : <User className="text-slate-400" />}
                        {u.username?.toLowerCase() === searchQuery.toLowerCase() && (
                          <div className="absolute -top-1 -right-1 bg-green-500 h-3 w-3 rounded-full border-2 border-white dark:border-brand-surface shadow-sm" />
                        )}
                      </div>
                      <div className="text-left flex-1 cursor-pointer" onClick={() => startConversation(u)}>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-bold dark:text-white">{u.username}</h4>
                          {u.username?.toLowerCase() === searchQuery.toLowerCase() && (
                            <span className="text-[9px] bg-green-500/10 text-green-500 px-1.5 py-0.5 rounded-md font-bold uppercase tracking-tighter">Match</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">Operative discovered</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            addFriend(u);
                          }}
                          className={`${profile?.friends?.includes(u.userId) ? 'bg-slate-500/10 text-slate-500' : 'bg-blue-600 text-white shadow-lg shadow-blue-600/20'} p-2 px-3 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all active:scale-95`}
                        >
                          {profile?.friends?.includes(u.userId) ? 'Friend' : 'Add'}
                        </button>
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            startConversation(u);
                            setShowAddFriendModal(false);
                          }}
                          className="bg-gray-100 dark:bg-slate-700 p-2 rounded-xl text-slate-600 dark:text-slate-300"
                        >
                          <MessageSquare size={16} />
                        </button>
                      </div>
                    </div>
                  ))
                ) : searchQuery ? (
                  <div className="p-8 text-center text-slate-500">
                    <Search className="mx-auto mb-3 opacity-20" size={48} />
                    <p className="text-sm">No users found matching "{searchQuery}"</p>
                  </div>
                ) : (
                  <div className="p-8 text-center text-slate-500">
                    <User className="mx-auto mb-3 opacity-20" size={48} />
                    <p className="text-sm">Enter a name to start searching</p>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
        {selectedProfile && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/80 backdrop-blur-md"
              onClick={() => setSelectedProfile(null)}
            />
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 40 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 40 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="relative w-full max-w-sm bg-white dark:bg-brand-surface rounded-[2.5rem] shadow-2xl overflow-hidden border border-gray-200 dark:border-slate-700/50"
            >
              <div className="h-32 bg-gradient-to-br from-blue-600 to-indigo-700 relative">
                <button 
                  onClick={() => setSelectedProfile(null)}
                  className="absolute top-6 right-6 p-2 bg-white/20 hover:bg-white/30 backdrop-blur-md text-white rounded-full transition-all"
                >
                  <Plus className="rotate-45" size={20} />
                </button>
              </div>
              
              <div className="px-8 pb-8 -mt-16 text-center">
                <div className="inline-block relative">
                  <div className="w-32 h-32 rounded-3xl bg-slate-100 dark:bg-brand-deep flex items-center justify-center overflow-hidden border-[6px] border-white dark:border-brand-surface shadow-2xl">
                    {selectedProfile.profilePicture ? (
                      <img src={selectedProfile.profilePicture} alt="Avatar" className="w-full h-full object-cover" />
                    ) : (
                      <User size={48} className="text-slate-500" />
                    )}
                  </div>
                  {selectedProfile.onlineStatus && selectedProfile.showOnlineStatus !== false && (
                    <div className="absolute bottom-2 right-2 h-6 w-6 bg-green-500 border-4 border-white dark:border-brand-surface rounded-full shadow-lg" />
                  )}
                </div>

                <div className="mt-4">
                  <h3 className="text-2xl font-bold dark:text-white tracking-tight flex items-center justify-center gap-2">
                    {selectedProfile.username}
                    {(selectedProfile.isAdmin || conversations.some(c => c.isCommunity && c.creatorId === selectedProfile.userId && (c.followerCount || 0) >= 100000)) && (
                      <Shield size={20} className="text-blue-500 fill-blue-500" />
                    )}
                  </h3>
                  <p className="text-xs font-bold text-blue-500 uppercase tracking-widest mt-1">
                    {selectedProfile.isAdmin ? 'Nindora Architect' : 'Strategic Member'}
                  </p>
                </div>

                <div className="mt-8 space-y-6 text-left">
                  <div className="bg-gray-50 dark:bg-brand-deep rounded-2xl p-4 border border-gray-100 dark:border-slate-700/50">
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2 px-1">Biography</p>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed italic px-1">
                      {selectedProfile.bio || "This operative hasn't classified a biography yet."}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-gray-50 dark:bg-brand-deep rounded-2xl p-4 border border-gray-100 dark:border-slate-700/50">
                      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">Status</p>
                      <p className={`text-xs font-bold ${selectedProfile.onlineStatus && selectedProfile.showOnlineStatus !== false ? 'text-green-500' : 'text-slate-400'}`}>
                        {selectedProfile.onlineStatus && selectedProfile.showOnlineStatus !== false ? 'ONLINE' : 'OFFLINE'}
                      </p>
                    </div>
                    <div className="bg-gray-50 dark:bg-brand-deep rounded-2xl p-4 border border-gray-100 dark:border-slate-700/50">
                      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">ID Verified</p>
                      <p className="text-xs font-bold text-blue-500 flex items-center gap-1">
                        <Shield size={10} /> POSITIVE
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex gap-2 mt-8">
                  <button 
                    onClick={() => {
                      startConversation(selectedProfile);
                      setSelectedProfile(null);
                    }}
                    className="flex-1 py-4 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-2xl shadow-[0_20px_50px_rgba(37,99,235,0.3)] transition-all active:scale-95 flex items-center justify-center gap-2"
                  >
                    <MessageSquare size={18} />
                    Initiate Link
                  </button>
                  <button 
                    onClick={async () => {
                      if (window.confirm(`Report ${selectedProfile?.username} for SECURITY BREACH or hacking?`)) {
                        try {
                          await addDoc(collection(db, 'system', 'reports', 'items'), {
                            reporterId: user?.uid,
                            reporterName: profile?.username,
                            targetId: selectedProfile?.userId,
                            targetName: selectedProfile?.username,
                            targetEmail: selectedProfile?.email,
                            type: 'SECURITY_BREACH',
                            reason: 'Manual User Report - Suspicious Activity',
                            timestamp: serverTimestamp(),
                            status: 'urgent'
                          });
                          alert("REPORT LOGGED. Nindora Security is now tracking this operative.");
                        } catch (err) {
                          console.error("Report failed:", err);
                        }
                      }
                    }}
                    className="px-4 py-4 bg-red-600/10 hover:bg-red-600 text-red-600 hover:text-white font-bold rounded-2xl transition-all border border-red-600/20 shadow-lg shadow-red-600/5 group"
                    title="Report Security Breach"
                  >
                    <Shield size={18} className="group-hover:scale-110 transition-transform" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 mt-3">
                  <button 
                    onClick={() => {
                      addFriend(selectedProfile);
                    }}
                    className="py-3 bg-green-600/10 hover:bg-green-600/20 text-green-600 font-bold rounded-xl text-xs transition-all flex items-center justify-center gap-2"
                  >
                    <Plus size={14} /> Add Friend
                  </button>
                  <button 
                    onClick={() => {
                      toggleBlockUser(selectedProfile);
                    }}
                    className={`py-3 ${profile?.blockedUsers?.includes(selectedProfile.userId) ? 'bg-slate-600/10 text-slate-600' : 'bg-red-600/10 text-red-600'} hover:opacity-80 font-bold rounded-xl text-xs transition-all flex items-center justify-center gap-2`}
                  >
                    <Shield size={14} /> {profile?.blockedUsers?.includes(selectedProfile.userId) ? 'Unblock' : 'Block / Ignore'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
        {showGroupMembersModal && activeConversation && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/80 backdrop-blur-md"
              onClick={() => setShowGroupMembersModal(false)}
            />
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="relative w-full max-w-md bg-white dark:bg-brand-surface rounded-3xl shadow-2xl overflow-hidden border border-gray-200 dark:border-slate-700/50"
            >
              <div className="p-8">
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h3 className="text-xl font-bold dark:text-white">Community Members</h3>
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mt-1">
                      {activeConversation.memberCount || activeConversation.participants.length} Active Operatives
                    </p>
                  </div>
                  <button onClick={() => setShowGroupMembersModal(false)} className="p-2 hover:bg-gray-100 dark:hover:bg-slate-700 rounded-full transition-all">
                    <Plus className="rotate-45" size={20} />
                  </button>
                </div>

                <div className="space-y-4 max-h-[400px] overflow-y-auto pr-2">
                  {[...new Set(activeConversation.participants)].map((pId, i) => {
                    const m = users.find(u => u.userId === pId) || { userId: pId, username: 'Collaborator', email: '' };
                    const isOwner = activeConversation.creatorId === user?.uid || user?.email?.toLowerCase() === 'alikhan87982882@gmail.com';
                    const isSelf = pId === user?.uid;

                    return (
                      <div key={`${pId}-${i}`} className="flex items-center justify-between p-3 rounded-2xl bg-gray-50 dark:bg-brand-deep border border-gray-100 dark:border-slate-700/50">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center overflow-hidden">
                            {(m as UserProfile).profilePicture ? <img src={(m as UserProfile).profilePicture} className="w-full h-full object-cover" /> : <User className="text-slate-400" size={18} />}
                          </div>
                          <div>
                            <p className="text-sm font-bold dark:text-white">{(m as UserProfile).username}</p>
                            <p className="text-[10px] text-slate-500 font-medium">
                              {pId === activeConversation.creatorId ? 'CREATOR' : 'MEMBER'}
                            </p>
                          </div>
                        </div>
                        {isOwner && !isSelf && (
                          <div className="flex gap-2">
                            {activeConversation.isCommunity && !activeConversation.admins?.includes(pId) && (
                              <button 
                                onClick={() => promoteToCommunityAdmin(activeConversation.id, pId)}
                                className="bg-blue-600/10 hover:bg-blue-600 text-blue-600 hover:text-white p-2 text-[10px] font-bold uppercase tracking-widest rounded-xl transition-all"
                              >
                                Admin
                              </button>
                            )}
                            <button 
                              onClick={() => kickMember(activeConversation.id, pId)}
                              className="bg-red-600/10 hover:bg-red-600 text-red-600 hover:text-white p-2 text-[10px] font-bold uppercase tracking-widest rounded-xl transition-all"
                            >
                              Kick
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          </div>
        )}
        {showCommunitySettingsModal && activeConversation && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/80 backdrop-blur-md"
              onClick={() => setShowCommunitySettingsModal(false)}
            />
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="relative w-full max-w-md bg-white dark:bg-brand-surface rounded-3xl shadow-2xl overflow-hidden border border-gray-200 dark:border-slate-700/50"
            >
              <div className="p-8">
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h3 className="text-xl font-bold dark:text-white">Community Settings</h3>
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mt-1">Manage Registry & Parameters</p>
                  </div>
                  <button onClick={() => setShowCommunitySettingsModal(false)} className="p-2 hover:bg-gray-100 dark:hover:bg-slate-700 rounded-full transition-all">
                    <Plus className="rotate-45" size={20} />
                  </button>
                </div>

                <div className="space-y-6">
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1 mb-2 block">Community Name</label>
                    <input
                      type="text"
                      className="w-full px-5 py-4 bg-gray-50 dark:bg-brand-deep border border-gray-200 dark:border-slate-700/50 rounded-2xl text-sm outline-none focus:ring-2 focus:ring-blue-500/50 transition-all dark:text-white font-medium"
                      value={editCommunityName}
                      onChange={(e) => setEditCommunityName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1 mb-2 block">Description</label>
                    <textarea
                      className="w-full px-5 py-4 bg-gray-50 dark:bg-brand-deep border border-gray-200 dark:border-slate-700/50 rounded-2xl text-sm outline-none focus:ring-2 focus:ring-blue-500/50 transition-all dark:text-white font-medium h-24 resize-none"
                      value={editCommunityDescription}
                      onChange={(e) => setEditCommunityDescription(e.target.value)}
                    />
                  </div>

                  <div className="flex flex-col gap-3">
                    <button 
                      onClick={() => setShowGroupMembersModal(true)}
                      className="w-full py-4 bg-gray-100 dark:bg-slate-700/30 text-slate-600 dark:text-slate-300 font-bold rounded-2xl hover:bg-gray-200 dark:hover:bg-slate-700/50 transition-all flex items-center justify-center gap-2"
                    >
                      <Users size={18} /> Manage Operatives
                    </button>
                    <button 
                      onClick={() => updateCommunity(activeConversation.id)}
                      className="w-full py-4 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-2xl shadow-xl transition-all"
                    >
                      Update Parameters
                    </button>
                    <button 
                      onClick={() => deleteCommunity(activeConversation.id)}
                      className="w-full py-4 bg-red-600/10 hover:bg-red-600 text-red-600 hover:text-white font-bold rounded-2xl transition-all flex items-center justify-center gap-2"
                    >
                      <LogOut size={18} /> Decommission Community
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
        {activeCall && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full h-full relative"
            >
              <JitsiMeeting
                domain="meet.jit.si"
                roomName={activeCall.roomName}
                configOverwrite={{
                  startWithAudioMuted: false,
                  startWithVideoMuted: activeCall.type === 'voice',
                  disableModeratorIndicator: true,
                  startScreenSharing: false,
                  enableEmailInStats: false,
                  prejoinPageEnabled: false,
                  enableWelcomePage: false,
                  defaultLanguage: 'en',
                  toolbarButtons: [
                    'microphone', 'camera', 'hangup', 'profile', 'chat', 
                    'settings', 'raisehand', 'videoquality', 'tileview', 
                    'videobackgroundblur', 'mute-everyone', 'security'
                  ],
                }}
                interfaceConfigOverwrite={{
                  DISABLE_JOIN_LEAVE_NOTIFICATIONS: false,
                  SHOW_JITSI_WATERMARK: false,
                  HIDE_DEEP_LINKING_LOGO: true,
                  GENERATE_ROOMNAMES_ON_WELCOME_PAGE: false,
                  DISPLAY_WELCOME_PAGE_CONTENT: false,
                  APP_NAME: 'Nindora',
                  NATIVE_APP_NAME: 'Nindora',
                }}
                userInfo={{
                  displayName: profile?.username || 'Operative',
                  email: user?.email || '',
                  avatarUrl: profile?.profilePicture || undefined
                } as any}
                onApiReady={(externalApi) => {
                  externalApi.addEventListener('videoConferenceLeft', () => {
                    setActiveCall(null);
                  });
                }}
                getIFrameRef={(iframeRef) => {
                  iframeRef.style.height = '100%';
                  iframeRef.style.width = '100%';
                }}
              />
              <button 
                onClick={() => setActiveCall(null)}
                className="absolute top-4 left-4 z-[210] p-2 bg-red-600 text-white rounded-full shadow-lg hover:bg-red-500 transition-all flex items-center gap-2 px-4 border border-white/20"
              >
                <Plus className="rotate-45" size={20} />
                <span className="text-[10px] font-bold uppercase tracking-widest">End Call</span>
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ChatStatus({ userId }: { userId: string }) {
  const [data, setData] = useState<{ onlineStatus: boolean; showOnlineStatus: boolean } | null>(null);
  useEffect(() => {
    const unsubscribe = onSnapshot(doc(db, 'users', userId), (d) => {
      const u = d.data();
      if (u) {
        setData({
          onlineStatus: u.onlineStatus || false,
          showOnlineStatus: u.showOnlineStatus !== false
        });
      }
    });
    return () => unsubscribe();
  }, [userId]);

  if (!data || !data.onlineStatus || !data.showOnlineStatus) return null;

  return <div className="absolute bottom-0 right-0 h-3 w-3 bg-green-500 border-2 border-white dark:border-zinc-950 rounded-full" />;
}
