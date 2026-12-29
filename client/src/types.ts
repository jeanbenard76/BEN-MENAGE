export interface User {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'member';
  avatar_color: string;
  receive_emails: number;
  created_at?: string;
}

export interface RoomStats {
  total: number;
  overdueCount: number;
  dueSoonCount: number;
  okCount: number;
  status: 'ok' | 'due_soon' | 'overdue';
  score: number;
  nextTaskTitle: string | null;
  worstDaysDelta: number | null;
}

export interface Room {
  id: string;
  name: string;
  icon: string;
  sort_order: number;
  polygon: string | null;
  label_x: number | null;
  label_y: number | null;
  show_on_plan: boolean;
  stats: RoomStats;
}

export type TaskCategory = 'menage' | 'entretien' | 'plantes' | 'linge' | 'poubelles';
export type TaskPriority = 'low' | 'normal' | 'high';
export type TaskStatus = 'overdue' | 'due_soon' | 'ok';

export interface Task {
  id: number;
  room_id: string;
  room_name: string;
  room_icon: string;
  title: string;
  description: string;
  category: TaskCategory;
  interval_days: number;
  last_done_at: string | null;
  last_done_by: number | null;
  last_done_by_name: string | null;
  next_due_at: string;
  assigned_to: number | null;
  assigned_name: string | null;
  assigned_color: string | null;
  estimated_minutes: number;
  priority: TaskPriority;
  email_reminder_enabled: boolean;
  reminder_grace_days: number | null;
  last_reminded_at: string | null;
  active: boolean;
  days_until_due: number;
  status: TaskStatus;
  suggested_next_user_id: number | null;
  suggested_next_user_name: string | null;
  suggested_next_user_color: string | null;
  suggested_reason: 'assigne' | 'alternance' | 'equilibre' | null;
  created_at: string;
  updated_at: string;
}

export interface TaskLog {
  id: number;
  task_id: number;
  task_title?: string;
  room_id?: string;
  room_name?: string;
  estimated_minutes?: number;
  user_id: number | null;
  user_name: string;
  avatar_color: string | null;
  completed_at: string;
  note: string;
}

export interface MemberFairnessStat {
  id: number;
  name: string;
  avatar_color: string;
  count: number;
  minutes: number;
  shareCountPct: number;
  shareMinutesPct: number;
}

export interface FairnessSummary {
  memberStats: MemberFairnessStat[];
  totalCount: number;
  totalMinutes: number;
  isBalanced: boolean;
  recommendedUser: {
    id: number;
    name: string;
    avatar_color: string;
  } | null;
  diffMinutes: number;
  diffCount: number;
  message: string;
}

export interface TaskTurnRow {
  task_id: number;
  title: string;
  room_id: string;
  room_name: string;
  room_icon: string;
  estimated_minutes: number;
  next_due_at: string;
  days_until_due: number;
  last_done_at: string | null;
  last_done_by: number | null;
  last_done_by_name: string | null;
  assigned_to: number | null;
  assigned_name: string | null;
  total_completions: number;
  counts_by_user: Record<number, number>;
  suggested_next_user_id: number | null;
  suggested_next_user_name: string | null;
  suggested_next_user_color: string | null;
  suggested_reason: 'assigne' | 'alternance' | 'equilibre' | null;
}

export interface HistoryResponse {
  period: string;
  fairness: FairnessSummary;
  logs: TaskLog[];
  taskTurns: TaskTurnRow[];
}

export interface Summary {
  today: string;
  globalScore: number;
  totalTasks: number;
  overdueCount: number;
  dueTodayCount: number;
  dueSoonCount: number;
  okCount: number;
  overdueMinutes: number;
  uncheckedShopping: number;
  lowStockCount: number;
  upcomingDeadlinesCount?: number;
  upcomingDeadlines?: Array<{
    id: number;
    title: string;
    category: string;
    due_date: string;
    remind_days_before: number;
    provider: string;
    days_until_due: number;
  }>;
  recentLogs: TaskLog[];
  weekByUser: Array<{
    id: number;
    name: string;
    avatar_color: string;
    completed_week: number;
    minutes_week: number;
  }>;
  monthByUser: Array<{
    id: number;
    name: string;
    avatar_color: string;
    completed_month: number;
    minutes_month: number;
  }>;
  fairness: FairnessSummary;
}

export interface ShoppingList {
  id: number;
  name: string;
  icon: string;
  sort_order: number;
  unchecked_count: number;
  total_count: number;
}

export interface ShoppingItem {
  id: number;
  list_id: number;
  name: string;
  quantity: string;
  category: string;
  note: string;
  checked: boolean;
  checked_at: string | null;
  stock_item_id: number | null;
  added_by: number | null;
  added_by_name: string | null;
  added_by_color: string | null;
  created_at: string;
}

export interface StockItem {
  id: number;
  name: string;
  category: string;
  room_id: string | null;
  room_name: string | null;
  status: 'ok' | 'low' | 'out';
  current_quantity: number;
  min_quantity: number;
  unit: string;
  default_quantity: string;
  notes: string;
  in_shopping_list: boolean;
  updated_at: string;
}

export interface AppSettings {
  household_name: string;
  app_url: string;
  email_enabled: string;
  email_check_time: string;
  default_grace_days: string;
  reminder_cooldown_days: string;
  email_include_low_stock: string;
  email_daily_global?: string;
  email_mode: 'shared_digest' | 'per_user';
  smtp_host: string;
  smtp_port: string;
  smtp_secure: string;
  smtp_user: string;
  smtp_pass: string;
  smtp_pass_configured: boolean;
  smtp_from: string;
  last_scheduler_run_date: string;
}

export interface ReminderCandidate {
  id: number;
  title: string;
  description: string;
  room_id: string;
  room_name: string;
  next_due_at: string;
  interval_days: number;
  estimated_minutes: number;
  assigned_name: string | null;
  days_overdue: number;
  grace_days: number;
  in_cooldown: boolean;
}

export interface EmailLog {
  id: number;
  sent_at: string;
  recipients: string;
  subject: string;
  task_count: number;
  status: 'sent' | 'failed' | 'skipped';
  error: string | null;
}

export interface RecipeIngredient {
  id?: number;
  recipe_id?: number;
  name: string;
  amount: number | null;
  unit: string;
  category: string;
  optional: boolean;
  sort_order?: number;
}

export interface MenuEntry {
  id: number;
  recipe_id: number;
  servings: number;
  day_label: string;
  created_at: string;
}

export interface Recipe {
  id: number;
  title: string;
  description: string;
  category: string;
  emoji: string;
  base_servings: number;
  prep_minutes: number;
  cook_minutes: number;
  steps: string;
  is_favorite: boolean;
  in_menu: boolean;
  menu_servings: number;
  is_thermomix: boolean;
  source: 'manual' | 'url' | 'cookidoo';
  source_url: string;
  external_id: string | null;
  image_url: string;
  share_token: string | null;
  utensils: string;
  created_by: number | null;
  created_at: string;
  updated_at: string;
  ingredients: RecipeIngredient[];
}

export interface ImportedRecipePreview {
  title: string;
  description: string;
  category: string;
  emoji: string;
  base_servings: number;
  prep_minutes: number;
  cook_minutes: number;
  steps: string;
  ingredients: Array<Omit<RecipeIngredient, 'id' | 'recipe_id' | 'sort_order'>>;
  is_thermomix: boolean;
  source: 'url' | 'cookidoo' | 'manual';
  source_url: string;
  external_id?: string | null;
  image_url: string;
  utensils: string;
  warning?: string;
}

export interface CookidooStatus {
  configured: boolean;
  connected: boolean;
  email: string;
  hasPassword: boolean;
  country: string;
  language: string;
  domain: string;
  profile: {
    username: string;
    devices: string[];
    connectedAt: string;
    domain: string;
  } | null;
}

export interface CookidooSearchHit {
  id: string;
  name: string;
  thumbnail: string | null;
  image: string | null;
  url: string;
  alreadyImported: boolean;
}

export interface CookidooCalendarDay {
  id: string;
  title: string;
  recipes: Array<{
    id: string;
    name: string;
    totalTime: number;
    thumbnail: string | null;
    image: string | null;
    url: string;
    alreadyImported: boolean;
  }>;
}

export interface CookidooCollectionsResponse {
  customCollections: Array<{
    id: string;
    name: string;
    chapters: Array<{
      name: string;
      recipes: Array<{ id: string; name: string; totalTime: number }>;
    }>;
  }>;
  managedCollections: Array<{
    id: string;
    name: string;
    chapters: Array<{
      name: string;
      recipes: Array<{ id: string; name: string; totalTime: number }>;
    }>;
  }>;
  customRecipes: Array<{
    id: string;
    name: string;
    servingSize: number;
    totalTime: number;
    thumbnail: string | null;
    alreadyImported: boolean;
  }>;
}

export type DeadlineCategory =
  | 'garantie'
  | 'logement'
  | 'assurance'
  | 'admin'
  | 'vehicule'
  | 'sante'
  | 'abonnement';

export interface HomeDeadline {
  id: number;
  title: string;
  category: DeadlineCategory;
  due_date: string;
  recurrence_months: number;
  remind_days_before: number;
  email_reminder_enabled: boolean;
  last_reminded_at: string | null;
  provider: string;
  reference: string;
  amount: string;
  notes: string;
  completed: boolean;
  days_until_due: number;
  status: 'overdue' | 'upcoming' | 'ok' | 'done';
  created_at: string;
  updated_at: string;
}

export type HomeNoteCategory = 'acces' | 'contacts' | 'equipements' | 'dimensions' | 'infos';
export type HomeNoteFieldType = 'phone' | 'email' | 'code' | 'url' | 'address' | 'text';

export interface HomeNoteField {
  type: HomeNoteFieldType;
  label: string;
  value: string;
}

export interface HomeNote {
  id: number;
  title: string;
  category: HomeNoteCategory;
  value: string;
  details: string;
  fields?: HomeNoteField[];
  pinned: boolean;
  updated_at: string;
}

export interface ChecklistItem {
  id: number;
  checklist_id: number;
  label: string;
  section: string;
  checked: boolean;
  sort_order: number;
}

export interface Checklist {
  id: number;
  title: string;
  emoji: string;
  description: string;
  sort_order: number;
  items: ChecklistItem[];
  checked_count: number;
  total_count: number;
}

export interface HomeBookData {
  deadlines: HomeDeadline[];
  notes: HomeNote[];
  checklists: Checklist[];
}

export interface DeadlineReminderCandidate {
  id: number;
  title: string;
  category: string;
  due_date: string;
  provider: string;
  days_until_due: number;
  remind_days_before: number;
  in_cooldown: boolean;
}

export type NavTab =
  | 'dashboard'
  | 'plan'
  | 'tasks'
  | 'history'
  | 'recipes'
  | 'shopping'
  | 'stocks'
  | 'homebook'
  | 'furnishing'
  | 'energy'
  | 'settings';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export type EnergyTariffType =
  | 'base'
  | 'hphc'
  | 'tempo'
  | 'weekend'
  | 'weekend_hc'
  | 'weekend_plus'
  | 'weekend_plus_hc'
  | 'zen_flex';

export interface EnergyTariff {
  id: number;
  code: string | null;
  name: string;
  provider: string;
  type: EnergyTariffType;
  power_kva: number;
  subscription_monthly: number;
  price_base: number | null;
  price_hp: number | null;
  price_hc: number | null;
  price_tempo_blue_hc: number | null;
  price_tempo_blue_hp: number | null;
  price_tempo_white_hc: number | null;
  price_tempo_white_hp: number | null;
  price_tempo_red_hc: number | null;
  price_tempo_red_hp: number | null;
  price_weekend: number | null;
  hc_ranges: string;
  is_current: number;
  enabled: number;
  notes: string;
}

export type ContractRegime = 'TRV' | 'indexe_trv' | 'prix_fixe' | 'marche_libre';

export interface TariffHistoryEntry {
  id: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  label: string;
  event: string;
  sub6Monthly: number;
  baseKwh: number;
  hpKwh: number;
  hcKwh: number;
  tempoBlueHc: number;
  tempoBlueHp: number;
  tempoWhiteHc: number;
  tempoWhiteHp: number;
  tempoRedHc: number;
  tempoRedHp: number;
  tempoSub6Monthly: number;
  zenOnlineBase: number;
  zenOnlineHp: number;
  zenOnlineHc: number;
  zenFixeBase: number;
  zenFixeHp: number;
  zenFixeHc: number;
  zenWeWk: number;
  zenWe: number;
  zenFlexEcoHc: number;
  zenFlexEcoHp: number;
  zenFlexSobHc: number;
  zenFlexSobHp: number;
  marcheM10Base: number;
  hphcBreakevenPct: number;
}

export interface LoadCurvePoint {
  ts: string;
  date: string;
  hour: number;
  minute: number;
  powerW: number;
  powerKw: number;
  kwh: number;
  isHc: boolean;
  isWeekend: boolean;
  tempoColor: 'BLUE' | 'WHITE' | 'RED';
  estCostEur: number;
}

export interface EnergyLoadCurve {
  availableDates: string[];
  dateFrom: string | null;
  dateTo: string | null;
  spanDays: number;
  stepMinutes: number;
  points: LoadCurvePoint[];
  stats: {
    totalKwh: number;
    hcKwh: number;
    hpKwh: number;
    hcSharePct: number;
    avgPowerW: number;
    p10PowerW: number;
    p95PowerW: number;
    maxPowerW: number;
    maxPowerTs: string | null;
    estimatedEnergyCostCurrent: number;
  };
}

export interface MonthlyProfitabilityRow {
  month: string;
  days: number;
  kwh: number;
  avgDailyKwh: number;
  hcSharePct: number;
  weekendSharePct: number;
  season: 'winter' | 'summer';
  tempoRedDays: number;
  tempoWhiteDays: number;
  tariffPeriodLabel: string;
  currentCost: number;
  bestOfferId: number | null;
  bestOfferName: string | null;
  bestCost: number;
  maxSavingsEur: number;
  byTariff: Array<{
    tariffId: number;
    code: string | null;
    name: string;
    cost: number;
    deltaVsCurrent: number;
    profitable: boolean;
  }>;
}

export interface BreakevenIndicator {
  id: string;
  label: string;
  comparison: string;
  thresholdLabel: string;
  measuredLabel: string;
  marginLabel: string;
  isProfitable: boolean;
  detail: string;
}

export interface TariffComparisonItem {
  tariffId: number;
  code: string | null;
  name: string;
  provider: string;
  type: EnergyTariffType;
  isCurrent: boolean;
  powerKva: number;
  subscriptionMonthly: number;
  periodSubscriptionCost: number;
  periodEnergyCost: number;
  periodTotalCost: number;
  savingsVsCurrentPeriod: number;
  annualProjectedCost: number;
  effectivePricePerKwh: number;
  savingsVsCurrentAnnual: number;
  breakdown: Record<string, { kwh: number; cost: number }>;
  notes: string;
  regime: ContractRegime;
  regimeLabel: string;
  revisionRule: string;
  sensitivityPlus10Eur: number;
  sensitivityMinus10Eur: number;
  periodSummary: {
    profitableMonths: number;
    losingMonths: number;
    totalMonths: number;
    winterDeltaEur: number;
    summerDeltaEur: number;
    bestMonth: { month: string; deltaEur: number } | null;
    worstMonth: { month: string; deltaEur: number } | null;
  };
}

export interface EnergyRecommendation {
  id: string;
  priority: 'high' | 'medium' | 'info';
  category: 'abonnement' | 'puissance' | 'horaire' | 'veille' | 'tempo';
  title: string;
  impactEurYear: number | null;
  description: string;
  action: string;
}

export interface EnergyAnalytics {
  hasData: boolean;
  hasLoadCurve: boolean;
  pricingMode: 'current' | 'historical';
  dataCoverage: {
    days: number;
    monthsCovered: number;
    hasWinter: boolean;
    hasSummer: boolean;
    reliability: 'high' | 'medium' | 'low';
    note: string;
  };
  summary: {
    dateFrom: string | null;
    dateTo: string | null;
    totalDays: number;
    readingsCount: number;
    totalKwh: number;
    avgDailyKwh: number;
    annualProjectedKwh: number;
    hcSharePct: number;
    weekendSharePct: number;
    co2KgAnnual: number;
    tempoSyncedDays: number;
  };
  powerAnalysis: {
    maxPowerVa: number;
    maxPowerKw: number;
    p99PowerW: number;
    recommendedKva: number;
    selectedKva: number;
    daysOver3Kva: number;
    daysOver6Kva: number;
    daysOver9Kva: number;
  };
  baseLoad: {
    watts: number;
    annualKwh: number;
    annualCostEur: number;
    status: 'low' | 'normal' | 'high';
    label: string;
  };
  tariffs: TariffComparisonItem[];
  bestTariff: TariffComparisonItem | null;
  currentTariff: TariffComparisonItem | null;
  monthlyProfitability: MonthlyProfitabilityRow[];
  breakevens: BreakevenIndicator[];
  tariffHistory: TariffHistoryEntry[];
  optimalHcWindows: Array<{
    range: string;
    label: string;
    hcSharePct: number;
    hcKwh: number;
  }>;
  hourlyProfile: Array<{
    hour: number;
    avgPowerW: number;
    maxPowerW: number;
    avgKwh: number;
    isHc: boolean;
  }>;
  weekdayProfile: Array<{
    dow: number;
    label: string;
    avgDailyKwh: number;
    hcSharePct: number;
  }>;
  heatmap: Array<{
    dow: number;
    hour: number;
    avgPowerW: number;
  }>;
  dailySeries: Array<{
    date: string;
    kwh: number;
    hcKwh: number;
    hpKwh: number;
    maxPowerVa: number | null;
    tempoColor: 'BLUE' | 'WHITE' | 'RED';
    isAnomaly: boolean;
  }>;
  monthlySeries: Array<{
    month: string;
    kwh: number;
    avgDailyKwh: number;
    hcSharePct: number;
    estimatedCost: number;
  }>;
  topPeaks: Array<{
    ts: string;
    date: string;
    hour: number;
    minute: number;
    powerW: number;
    kwh: number;
  }>;
  recommendations: EnergyRecommendation[];
}

export interface EnergyApiConfig {
  provider: 'conso_api' | 'myelectricaldata';
  prm: string;
  tokenConfigured: boolean;
  hcRanges: string;
  autoSync?: boolean;
  lastSyncAt?: string | null;
  lastSyncStatus?: string | null;
  lastSyncSummary?: string | null;
}

export type FurnishingCategory =
  | 'canape'
  | 'fauteuil'
  | 'table_basse'
  | 'meuble_tv'
  | 'table'
  | 'chaises'
  | 'rangement'
  | 'lit'
  | 'bureau'
  | 'luminaire'
  | 'tapis'
  | 'deco';

export type FurnishingStatus = 'idea' | 'shortlist' | 'chosen' | 'bought' | 'rejected';
export type FurnishingCornerSide = '' | 'gauche' | 'droite' | 'reversible' | 'panoramique';

export interface FurnishingItem {
  id: number;
  title: string;
  category: FurnishingCategory;
  room_id: string | null;
  room_name?: string | null;
  url: string;
  image_url: string;
  store: string;
  price: number | null;
  length_cm: number | null;
  depth_cm: number | null;
  height_cm: number | null;
  is_corner: boolean;
  corner_side: FurnishingCornerSide;
  color_material: string;
  status: FurnishingStatus;
  is_favorite: boolean;
  notes: string;
  added_by: number | null;
  added_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface FurnishingConstraint {
  max_length_cm: number | null;
  max_depth_cm: number | null;
  max_height_cm: number | null;
  max_price: number | null;
}

export interface ImportedFurnishingPreview {
  title: string;
  url: string;
  image_url: string;
  store: string;
  price: number | null;
  length_cm: number | null;
  depth_cm: number | null;
  height_cm: number | null;
  is_corner: boolean;
  corner_side: FurnishingCornerSide;
  color_material: string;
  category: FurnishingCategory;
  warning?: string;
}
