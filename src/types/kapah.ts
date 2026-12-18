export type IntegrationStatus =
  | 'FUNCIONANDO'
  | 'PENDIENTE DE CONFIGURACIÓN'
  | 'NO COMPATIBLE';

export type ViewportMode = 'auto' | 'tv' | 'mobile';

export type FreeAiProviderId = 'groq' | 'gemini' | 'openrouter' | 'mistral';

export interface Goal {
  id: number;
  title: string;
  description: string;
  category: string;
  progress: number;
  target_date: string | null;
  status: 'active' | 'completed' | 'paused';
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: number;
  title: string;
  notes: string;
  priority: 'low' | 'medium' | 'high';
  status: 'pending' | 'in_progress' | 'completed';
  due_date: string | null;
  goal_id: number | null;
  source: string;
  external_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface CalendarEvent {
  id: number;
  title: string;
  start_time: string;
  end_time: string;
  location: string;
  category: string;
  source: string;
  external_id: string | null;
  is_demo: number;
  created_at: string;
}

export interface Reminder {
  id: number;
  title: string;
  trigger_time: string | null;
  trigger_type: 'time' | 'presence';
  is_done: number;
  source: string;
  external_id: string | null;
  created_at: string;
}

export interface TimerItem {
  id: number;
  label: string;
  duration_seconds: number;
  target_epoch_ms: number;
  status: 'running' | 'completed' | 'cancelled';
  created_at: string;
}

export type StudyDifficulty = 'baja' | 'media' | 'alta';

export interface StudyTopic {
  name: string;
  difficulty: StudyDifficulty;
}

export interface StudyExam {
  id: number;
  subject: string;
  exam_date: string;
  difficulty: StudyDifficulty;
  topics: StudyTopic[];
  total_recommended_hours: number;
  explanation: string;
  created_at: string;
}

export interface StudySession {
  id: number;
  exam_id: number;
  subject: string;
  session_date: string;
  topic: string;
  duration_minutes: number;
  is_review: number;
  status: 'pending' | 'completed' | 'skipped';
  notes: string;
  created_at: string;
}

export interface StudyUnavailableDay {
  day_date: string;
  reason: string;
}

export interface BraviaScheduleConfig {
  id: number;
  enabled: number;
  power_on_time: string;
  power_off_time: string;
  weekdays_only: number;
  mac_address: string;
  last_run_summary: string;
  updated_at: string;
}

export interface MemoryItem {
  id: number;
  content: string;
  category: string;
  authorized_by_user: number;
  created_at: string;
}

export interface RoutineAction {
  type:
    | 'bravia_power_off'
    | 'bravia_power_on'
    | 'mute_kapah'
    | 'unmute_kapah'
    | 'prepare_tomorrow_summary'
    | 'check_presence'
    | 'show_dashboard_tasks'
    | 'ha_service';
  label: string;
  params?: Record<string, string | number | boolean>;
}

export interface Routine {
  id: number;
  name: string;
  description: string;
  trigger_type: 'focus_rest' | 'presence_arrival' | 'manual';
  trigger_label: string;
  actions: RoutineAction[];
  is_enabled: number;
  last_triggered_at: string | null;
  created_at: string;
}

export interface DeviceRecord {
  id: number;
  slug: string;
  name: string;
  device_type:
    | 'macbook'
    | 'bravia_tv'
    | 'iphone'
    | 'xbox'
    | 'echo_dot'
    | 'webcam'
    | 'hdmi_capture';
  room: string;
  integration_status: IntegrationStatus;
  status_reason: string;
  power_state: 'on' | 'off' | 'standby' | 'unknown';
  volume: number | null;
  active_source: string | null;
  last_seen_at: string | null;
}

export interface ActivityLog {
  id: number;
  module: string;
  action: string;
  detail: string;
  level: 'info' | 'warn' | 'error';
  created_at: string;
}

export interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  has_image: number;
  tools_used: string | null;
  created_at: string;
}

export interface SystemStateFlags {
  notificationsMuted: boolean;
  focusMode: string;
  lastPresenceCheck: string | null;
  presenceDetected: boolean;
  operatorName: string;
  wakeWord: string;
  voiceFirstEnabled: boolean;
  voicePrivacyPaused: boolean;
  aiProvider: FreeAiProviderId;
  aiModel: string;
  briefTvReplies: boolean;
  rememberPreferences: boolean;
  weatherCity: string;
  weatherLat: number;
  weatherLon: number;
}

export interface WeatherSummary {
  online: boolean;
  city: string;
  temperatureC: number | null;
  apparentTempC: number | null;
  humidityPct: number | null;
  windKmh: number | null;
  conditionLabel: string;
  updatedAt: string;
  source: string;
  error?: string;
}

export interface AiProviderStatusItem {
  id: FreeAiProviderId;
  name: string;
  configured: boolean;
  freeTierInfo: string;
  rateLimits: string;
  requiresCard: boolean;
  cooldownUntil: string | null;
  requestsToday: number;
  lastError: string | null;
  models: string[];
}

export interface AiCapabilitiesStatus {
  activeProvider: FreeAiProviderId;
  activeModel: string;
  briefTvReplies: boolean;
  rememberPreferences: boolean;
  economicGuardActive: boolean;
  economicGuardNote: string;
  failoverOrder: FreeAiProviderId[];
  summaryInfo: {
    hasSummary: boolean;
    summarizedCount: number;
    updatedAt: string | null;
  };
  providers: AiProviderStatusItem[];
}

export interface TransitConfig {
  id: number;
  city: string;
  provider: 'emt_madrid' | 'gtfs_feed' | 'manual_schedule';
  stop_id: string;
  stop_name: string;
  favorite_lines: string;
  destination: string;
  morning_departure_time: string;
  gtfs_url: string;
  updated_at: string;
}

export interface TransitSchedule {
  id: number;
  stop_id: string;
  line: string;
  destination: string;
  scheduled_time: string;
  days_of_week: string;
}

export interface TransitDeparture {
  line: string;
  destination: string;
  estimateMinutes: number | null;
  scheduledTime: string | null;
  distanceMeters?: number | null;
  isRealtime: boolean;
  sourceLabel: string;
}

export interface TransitLiveStatus {
  config: TransitConfig;
  schedules: TransitSchedule[];
  status: IntegrationStatus;
  dataMode: 'realtime_official' | 'scheduled_only' | 'unconfigured';
  statusMessage: string;
  departures: TransitDeparture[];
  incidents: string[];
  lastCheckedAt: string;
}

export interface IntegrationModuleInfo {
  id: string;
  name: string;
  category: string;
  status: IntegrationStatus;
  summary: string;
  requirements: string;
}

export interface KapahSnapshot {
  goals: Goal[];
  tasks: Task[];
  calendarEvents: CalendarEvent[];
  reminders: Reminder[];
  timers: TimerItem[];
  studyExams: StudyExam[];
  studySessions: StudySession[];
  studyUnavailableDays: StudyUnavailableDay[];
  braviaSchedule: BraviaScheduleConfig;
  memories: MemoryItem[];
  routines: Routine[];
  devices: DeviceRecord[];
  activities: ActivityLog[];
  chatMessages: ChatMessage[];
  systemFlags: SystemStateFlags;
  integrations: IntegrationModuleInfo[];
  transitConfig: TransitConfig;
  transitSchedules: TransitSchedule[];
  stats: {
    totalTasks: number;
    completedTasks: number;
    pendingTasks: number;
    activeGoals: number;
    avgGoalProgress: number;
    upcomingEventsToday: number;
    pendingReminders: number;
    runningTimers: number;
    pendingStudyToday: number;
    connectedClients: number;
  };
}
