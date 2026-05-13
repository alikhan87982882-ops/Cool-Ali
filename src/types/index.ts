export interface UserProfile {
  userId: string;
  username: string;
  usernameLower?: string;
  email: string;
  profilePicture?: string;
  bio?: string;
  onlineStatus: boolean;
  isAdmin: boolean;
  isBanned: boolean;
  role?: string;
  banUntil?: any;
  strikesCount?: number;
  friends?: string[];
  blockedUsers?: string[];
  lastSeen: any;
  showOnlineStatus: boolean;
}

export interface Message {
  id: string;
  senderId: string;
  senderName?: string;
  text?: string;
  isOwner?: boolean;
  imageUrl?: string;
  timestamp: any;
  type: 'text' | 'image' | 'call';
  status: 'sent' | 'delivered' | 'read';
  callType?: 'voice' | 'video';
  callRoom?: string;
}

export interface Conversation {
  id: string;
  participants: string[];
  lastMessage?: string;
  lastMessageTime?: any;
  typing?: Record<string, boolean>;
  unreadCount?: Record<string, number>;
  isGroup?: boolean;
  name?: string;
  description?: string;
  creatorId?: string;
  isCommunity?: boolean;
  memberCount?: number;
  followerCount?: number;
  followerList?: string[];
  admins?: string[];
}

export interface AdminSettings {
  imageSendingEnabled: boolean;
  chatbotEnabled: boolean;
  registrationEnabled: boolean;
}

export interface RoleConfig {
  id: string;
  name: string;
  permissions: string[];
  color?: string;
}
