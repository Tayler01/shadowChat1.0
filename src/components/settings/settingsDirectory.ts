import {
  Accessibility, Activity, BarChart3, Bell, BookOpen, Clock3, Eye, Film, KeyRound,
  ListChecks, LogOut, MapPin, MessageSquarePlus, Palette, Shield, ShieldAlert,
  Smartphone, Ticket, Trash2, UserRound, Volume2,
} from 'lucide-react'
import { BOARDS_FEATURE_ENABLED, ESP_ADMIN_FEATURE_ENABLED, MEMBER_REPORTING_FEATURE_ENABLED } from '../../config/featureFlags'

export type SettingsSectionId =
  | 'notifications-audio'
  | 'accessibility-comfort'
  | 'feedback'
  | 'safety-reports'
  | 'app-setup-guide'
  | 'admin'
  | 'color-layout'
  | 'account-profile'

export type SettingsSection = {
  id: SettingsSectionId
  target?: string
  keywords?: string
  title: string
  description: string
  icon: React.ComponentType<{ className?: string }>
}

export type AdminSectionId =
  | 'access'
  | 'invites'
  | 'operations-health'
  | 'automation-approvals'
  | 'bridge-pairing'
  | 'shado-tv-studio'
  | 'shadow-mystery-studio'
  | 'shadow-pin-activity'
  | 'news-sources'
  | 'feedback-review'
  | 'case-center'

export type AdminSection = {
  operator: true
  id: AdminSectionId
  title: string
  description: string
  icon: React.ComponentType<{ className?: string }>
  fullAdminOnly?: boolean
}

export const sections: SettingsSection[] = [
  { id: 'account-profile', title: 'Account & Profile', description: 'Edit your profile', keywords: 'avatar photo banner name bio identity invisible presence connections', icon: UserRound },
  { id: 'notifications-audio', title: 'Notifications & Audio', description: 'Push, sounds and quiet hours', keywords: 'device phone delivery permissions', icon: Bell },
  { id: 'color-layout', title: 'Color & Layout', description: 'Themes', keywords: 'appearance wallpaper background light dark', icon: Palette },
  { id: 'accessibility-comfort', title: 'Accessibility & Comfort', description: 'Text, motion, touch and media', keywords: 'profiles calm visibility', icon: Accessibility },
  ...(MEMBER_REPORTING_FEATURE_ENABLED ? [{
    id: 'safety-reports', title: 'Safety Reports', description: 'Private reports and updates', icon: ShieldAlert,
  } as const] : []),
  { id: 'app-setup-guide', title: 'App Setup & User Guide', description: 'Phone setup and tips', keywords: 'install tutorial video iPhone Android home screen help', icon: BookOpen },
  { id: 'feedback', title: 'Feedback', description: 'Report a bug or suggest a feature', keywords: 'idea screenshots keyboard comparison help', icon: MessageSquarePlus },
  { id: 'admin', title: 'Admin', description: 'Operator tools', icon: KeyRound },
]

// The directory, search results and the in-page menu use the same destinations.
export const shortcuts: SettingsSection[] = [
  { id: 'account-profile', target: 'privacy', title: 'Blocked users', description: 'Privacy and safety', keywords: 'unblock people', icon: Shield },
  { id: 'account-profile', target: 'weather', title: 'Weather location', description: 'Private default location', keywords: 'city postal zip code', icon: MapPin },
  { id: 'account-profile', target: 'session', title: 'Sign out', description: 'End this session', keywords: 'device logout email', icon: LogOut },
  { id: 'account-profile', target: 'deletion', title: 'Delete account', description: 'Account removal', icon: Trash2 },
  { id: 'notifications-audio', target: 'presentation', title: 'Presentation & Privacy', description: 'Previews and quick actions', keywords: 'media lock screen banner private sender mark read', icon: Eye },
  { id: 'notifications-audio', target: 'alerts', title: 'Alert types', description: 'Messages, activity and games', keywords: 'mentions replies reactions hype shadowpin connections direct dm general chat checkers active users presence audience', icon: Bell },
  { id: 'notifications-audio', target: 'badge', title: 'Home Screen Badge', description: 'Unread counts on the app icon', icon: Smartphone },
  { id: 'notifications-audio', target: 'schedule', title: 'Quiet hours & mutes', description: 'Schedule or snooze push alerts', keywords: 'mute all pause general chat silence', icon: Clock3 },
  { id: 'notifications-audio', target: 'effects', title: 'Sound & vibration', description: 'App effects and push sounds', keywords: 'audio mute hype android', icon: Volume2 },
  { id: 'notifications-audio', target: 'sounds', title: 'Notification sounds', description: 'Choose a tone for each alert', keywords: 'ringtone audio effects silent push vibration preview', icon: Volume2 },
  { id: 'accessibility-comfort', target: 'fine-tune', title: 'Text, motion & media', description: 'Fine tune your controls', keywords: 'size font large spacing contrast transparency autoplay playback touch', icon: Accessibility },
  { id: 'accessibility-comfort', target: 'sensory', title: 'Sounds & haptics', description: 'Device feedback and volume', keywords: 'interface effects celebration mute vibration strength', icon: Volume2 },
]

const tools: Omit<AdminSection, 'operator'>[] = [
  {
    id: 'access',
    title: 'Admin Access',
    description: 'Manage sub-admin roles',
    icon: Shield,
    fullAdminOnly: true,
  },
  {
    id: 'invites',
    title: 'Invites',
    description: 'Create and review signup codes',
    icon: Ticket,
  },
  {
    id: 'operations-health',
    title: 'Operations Health',
    description: 'Release status, services and push',
    icon: Activity,
  },
  {
    id: 'automation-approvals',
    title: 'Automation Approvals',
    description: 'Review requests before work starts',
    icon: ListChecks,
    fullAdminOnly: true,
  },
  ...(ESP_ADMIN_FEATURE_ENABLED ? [{
    id: 'bridge-pairing' as const,
    title: 'ESP Bridge Pairing',
    description: 'Approve bridge pairing codes for operator-owned devices.',
    icon: KeyRound,
  }] : []),
  {
    id: 'shado-tv-studio',
    title: 'Shado TV Studio',
    description: 'Episodes, trailers and premieres',
    icon: Film,
  },
  {
    id: 'shadow-mystery-studio',
    title: 'Shadow Mystery Studio',
    description: 'Stories, chapters and artwork',
    icon: BookOpen,
  },
  {
    id: 'shadow-pin-activity',
    title: 'Shadow Pin Activity',
    description: 'Visits and engagement',
    icon: BarChart3,
  },
  ...(BOARDS_FEATURE_ENABLED ? [{
    id: 'news-sources' as const,
    title: 'News Sources',
    description: 'Manage tracked X and Truth accounts for the Today Board.',
    icon: KeyRound,
  }] : []),
  {
    id: 'case-center',
    title: 'Safety Case Center',
    description: 'Review cases and evidence',
    icon: ShieldAlert,
  },
  {
    id: 'feedback-review',
    title: 'Feedback Review',
    description: 'Bugs, ideas and attachments',
    icon: MessageSquarePlus,
  },
]

export const adminSections: AdminSection[] = tools.map(tool => ({ ...tool, operator: true }))
