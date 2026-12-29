import type {
  AppSettings,
  Checklist,
  ChecklistItem,
  CookidooCalendarDay,
  CookidooCollectionsResponse,
  CookidooSearchHit,
  CookidooStatus,
  DeadlineReminderCandidate,
  EmailLog,
  EnergyAnalytics,
  EnergyApiConfig,
  EnergyLoadCurve,
  EnergyTariff,
  FurnishingConstraint,
  FurnishingItem,
  HistoryResponse,
  HomeBookData,
  HomeDeadline,
  HomeNote,
  ImportedFurnishingPreview,
  ImportedRecipePreview,
  MenuEntry,
  Recipe,
  RecipeIngredient,
  ReminderCandidate,
  Room,
  ShoppingItem,
  ShoppingList,
  StockItem,
  Summary,
  Task,
  TaskLog,
  User,
} from '../types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data?.error || `Erreur HTTP ${res.status}`, res.status);
  }
  return data as T;
}

export const api = {
  // Auth
  getAuthStatus: () =>
    request<{ needsSetup: boolean; user: User | null; householdName: string }>('/api/auth/status'),
  setup: (payload: {
    householdName?: string;
    primaryUser: { name: string; email: string; password: string; avatarColor?: string };
    partnerUser?: { name: string; email: string; password: string; avatarColor?: string } | null;
  }) => request<{ user: User }>('/api/auth/setup', { method: 'POST', body: JSON.stringify(payload) }),
  login: (email: string, password: string) =>
    request<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  getUsers: () => request<{ users: User[] }>('/api/auth/users'),
  createUser: (payload: {
    name: string;
    email: string;
    password: string;
    avatarColor?: string;
    receiveEmails?: boolean;
  }) => request<{ user: User }>('/api/auth/users', { method: 'POST', body: JSON.stringify(payload) }),
  updateUser: (
    id: number,
    payload: {
      name?: string;
      email?: string;
      password?: string;
      avatarColor?: string;
      receiveEmails?: boolean;
    }
  ) =>
    request<{ user: User }>(`/api/auth/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteUser: (id: number) => request<{ ok: boolean }>(`/api/auth/users/${id}`, { method: 'DELETE' }),

  // Rooms
  getRooms: () => request<{ rooms: Room[] }>('/api/rooms'),

  // Tasks
  getTasks: (roomId?: string) =>
    request<{ tasks: Task[] }>(
      roomId && roomId !== 'all' ? `/api/tasks?room_id=${encodeURIComponent(roomId)}` : '/api/tasks'
    ),
  getSummary: () => request<Summary>('/api/tasks/summary'),
  createTask: (payload: Partial<Task>) =>
    request<{ task: Task }>('/api/tasks', { method: 'POST', body: JSON.stringify(payload) }),
  updateTask: (id: number, payload: Partial<Task>) =>
    request<{ task: Task }>(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  completeTask: (id: number, payload?: { done_date?: string; note?: string; user_id?: number }) =>
    request<{ task: Task; logId?: number }>(`/api/tasks/${id}/complete`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
  snoozeTask: (id: number, days = 2) =>
    request<{ task: Task }>(`/api/tasks/${id}/snooze`, {
      method: 'POST',
      body: JSON.stringify({ days }),
    }),
  getTaskLogs: (id: number) => request<{ logs: TaskLog[] }>(`/api/tasks/${id}/logs`),
  getHistory: (params?: { days?: string; user_id?: string; room_id?: string }) => {
    const qs = new URLSearchParams();
    if (params?.days) qs.set('days', params.days);
    if (params?.user_id && params.user_id !== 'all') qs.set('user_id', params.user_id);
    if (params?.room_id && params.room_id !== 'all') qs.set('room_id', params.room_id);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<HistoryResponse>(`/api/tasks/history${suffix}`);
  },
  updateTaskLog: (logId: number, payload: { user_id?: number; note?: string }) =>
    request<{ ok: boolean }>(`/api/tasks/logs/${logId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteTaskLog: (logId: number) =>
    request<{ ok: boolean }>(`/api/tasks/logs/${logId}`, { method: 'DELETE' }),
  deleteTask: (id: number) => request<{ ok: boolean }>(`/api/tasks/${id}`, { method: 'DELETE' }),

  // Shopping
  getShopping: () => request<{ lists: ShoppingList[]; items: ShoppingItem[] }>('/api/shopping/lists'),
  createShoppingList: (name: string, icon?: string) =>
    request<{ list: ShoppingList }>('/api/shopping/lists', {
      method: 'POST',
      body: JSON.stringify({ name, icon }),
    }),
  deleteShoppingList: (id: number) =>
    request<{ ok: boolean }>(`/api/shopping/lists/${id}`, { method: 'DELETE' }),
  createShoppingItem: (payload: {
    list_id: number;
    name: string;
    quantity?: string;
    category?: string;
    note?: string;
    stock_item_id?: number | null;
  }) =>
    request<{ item: ShoppingItem }>('/api/shopping/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateShoppingItem: (
    id: number,
    payload: Partial<Pick<ShoppingItem, 'name' | 'quantity' | 'category' | 'note' | 'checked'>>
  ) =>
    request<{ item: ShoppingItem }>(`/api/shopping/items/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteShoppingItem: (id: number) =>
    request<{ ok: boolean }>(`/api/shopping/items/${id}`, { method: 'DELETE' }),
  clearCheckedShopping: (listId: number) =>
    request<{ deleted: number }>(`/api/shopping/lists/${listId}/clear-checked`, {
      method: 'POST',
    }),

  // Stocks
  getStocks: () => request<{ items: StockItem[] }>('/api/stocks'),
  createStock: (payload: {
    name: string;
    category?: string;
    room_id?: string | null;
    status?: 'ok' | 'low' | 'out';
    current_quantity?: number;
    min_quantity?: number;
    unit?: string;
    default_quantity?: string;
    notes?: string;
  }) => request<{ item: StockItem }>('/api/stocks', { method: 'POST', body: JSON.stringify(payload) }),
  updateStock: (
    id: number,
    payload: Partial<
      Pick<
        StockItem,
        | 'name'
        | 'category'
        | 'room_id'
        | 'status'
        | 'current_quantity'
        | 'min_quantity'
        | 'unit'
        | 'default_quantity'
        | 'notes'
      >
    >
  ) =>
    request<{ item: StockItem }>(`/api/stocks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  addStockToShopping: (id: number, listId?: number) =>
    request<{ ok: boolean; alreadyInList: boolean }>(`/api/stocks/${id}/add-to-shopping`, {
      method: 'POST',
      body: JSON.stringify({ list_id: listId }),
    }),
  deleteStock: (id: number) => request<{ ok: boolean }>(`/api/stocks/${id}`, { method: 'DELETE' }),

  // Settings & Emails
  getSettings: () =>
    request<{
      settings: AppSettings;
      previewTasks: ReminderCandidate[];
      previewDeadlines?: DeadlineReminderCandidate[];
      emailLogs: EmailLog[];
    }>('/api/settings'),
  saveSettings: (payload: Record<string, string | number | boolean>) =>
    request<{ ok: boolean }>('/api/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  sendTestEmail: (email?: string) =>
    request<{ ok: boolean; message: string }>('/api/settings/test-email', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  sendRemindersNow: (ignoreCooldown = true) =>
    request<{ sent: boolean; emailsSent: number; taskCount: number; message: string }>(
      '/api/settings/send-reminders-now',
      { method: 'POST', body: JSON.stringify({ ignoreCooldown }) }
    ),

  // Recipes
  getRecipes: () =>
    request<{ recipes: Recipe[]; menuEntries: MenuEntry[]; defaultServings: number }>('/api/recipes'),
  addMenuEntry: (payload: { recipe_id: number; servings?: number; day_label?: string }) =>
    request<{ entry: MenuEntry; menuEntries: MenuEntry[] }>('/api/recipes/menu', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMenuEntry: (entryId: number, payload: { servings?: number; day_label?: string }) =>
    request<{ entry: MenuEntry; menuEntries: MenuEntry[] }>(`/api/recipes/menu/${entryId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteMenuEntry: (entryId: number) =>
    request<{ ok: boolean; menuEntries: MenuEntry[] }>(`/api/recipes/menu/${entryId}`, {
      method: 'DELETE',
    }),
  setDefaultServings: (servings: number) =>
    request<{ defaultServings: number }>('/api/recipes/default-servings', {
      method: 'PUT',
      body: JSON.stringify({ servings }),
    }),
  createRecipe: (payload: {
    title: string;
    description?: string;
    category?: string;
    emoji?: string;
    base_servings?: number;
    prep_minutes?: number;
    cook_minutes?: number;
    steps?: string;
    is_thermomix?: boolean;
    source?: 'manual' | 'url' | 'cookidoo';
    source_url?: string;
    external_id?: string | null;
    image_url?: string;
    utensils?: string;
    ingredients?: Array<Omit<RecipeIngredient, 'id' | 'recipe_id' | 'sort_order'>>;
  }) => request<{ recipe: Recipe }>('/api/recipes', { method: 'POST', body: JSON.stringify(payload) }),
  updateRecipe: (
    id: number,
    payload: Partial<{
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
      source_url: string;
      utensils: string;
      ingredients: Array<Omit<RecipeIngredient, 'id' | 'recipe_id' | 'sort_order'>>;
    }>
  ) =>
    request<{ recipe: Recipe }>(`/api/recipes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  importRecipeUrl: (url: string) =>
    request<{ preview: ImportedRecipePreview }>('/api/recipes/import-url', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  parseRecipeText: (payload: { text: string; title?: string; servings?: number }) =>
    request<{ preview: ImportedRecipePreview }>('/api/recipes/parse-text', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  shareRecipe: (id: number) =>
    request<{ share_token: string; share_url: string }>(`/api/recipes/${id}/share`, {
      method: 'POST',
    }),
  unshareRecipe: (id: number) =>
    request<{ ok: boolean }>(`/api/recipes/${id}/share`, { method: 'DELETE' }),
  deleteRecipe: (id: number) => request<{ ok: boolean }>(`/api/recipes/${id}`, { method: 'DELETE' }),
  clearRecipeMenu: () => request<{ ok: boolean }>('/api/recipes/clear-menu', { method: 'POST' }),
  addRecipeItemsToShopping: (payload: {
    list_id?: number;
    clearMenu?: boolean;
    items: Array<{ name: string; quantity: string; category: string; note?: string }>;
  }) =>
    request<{ ok: boolean; addedCount: number; mergedCount: number; listName: string }>(
      '/api/recipes/add-to-shopping',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  // Cookidoo / Thermomix API
  getCookidooStatus: () => request<CookidooStatus>('/api/cookidoo/status'),
  saveCookidooConfig: (payload: {
    email: string;
    password?: string;
    country?: string;
    language?: string;
  }) =>
    request<CookidooStatus>('/api/cookidoo/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  connectCookidoo: () =>
    request<{ ok: boolean; profile: CookidooStatus['profile']; status: CookidooStatus }>(
      '/api/cookidoo/connect',
      { method: 'POST' }
    ),
  disconnectCookidoo: () =>
    request<{ ok: boolean; status: CookidooStatus }>('/api/cookidoo/disconnect', {
      method: 'POST',
    }),
  searchCookidoo: (q: string, page = 0) =>
    request<{ total: number; recipes: CookidooSearchHit[] }>(
      `/api/cookidoo/search?q=${encodeURIComponent(q)}&page=${page}`
    ),
  importCookidooRecipe: (recipeId: string, opts?: { addToMenu?: boolean; servings?: number }) =>
    request<{ recipe: Recipe; updated: boolean }>(
      `/api/cookidoo/import/${encodeURIComponent(recipeId)}`,
      { method: 'POST', body: JSON.stringify(opts || {}) }
    ),
  getCookidooCalendar: (day?: string) =>
    request<{ day: string; days: CookidooCalendarDay[] }>(
      day ? `/api/cookidoo/calendar?day=${encodeURIComponent(day)}` : '/api/cookidoo/calendar'
    ),
  planCookidooRecipe: (externalId: string, day: string) =>
    request<{ ok: boolean; day: string }>('/api/cookidoo/calendar/plan', {
      method: 'POST',
      body: JSON.stringify({ externalId, day }),
    }),
  importCookidooWeek: (day?: string) =>
    request<{ importedCount: number; message: string }>('/api/cookidoo/calendar/import-week', {
      method: 'POST',
      body: JSON.stringify({ day }),
    }),
  getCookidooCollections: () => request<CookidooCollectionsResponse>('/api/cookidoo/collections'),
  importCookidooCustomRecipe: (customId: string) =>
    request<{ recipe: Recipe }>(`/api/cookidoo/import-custom/${encodeURIComponent(customId)}`, {
      method: 'POST',
    }),
  syncCookidooShopping: (listId?: number) =>
    request<{ addedCount: number; mergedCount: number; message: string }>(
      '/api/cookidoo/sync-shopping',
      { method: 'POST', body: JSON.stringify({ list_id: listId }) }
    ),

  // HomeBook (Deadlines, Apartment Notes & Reusable Checklists)
  getHomeBook: () => request<HomeBookData>('/api/homebook'),
  createDeadline: (payload: Partial<HomeDeadline>) =>
    request<{ deadline: HomeDeadline }>('/api/homebook/deadlines', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDeadline: (id: number, payload: Partial<HomeDeadline>) =>
    request<{ deadline: HomeDeadline }>(`/api/homebook/deadlines/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  completeDeadline: (id: number) =>
    request<{ deadline: HomeDeadline }>(`/api/homebook/deadlines/${id}/complete`, {
      method: 'POST',
    }),
  deleteDeadline: (id: number) =>
    request<{ ok: boolean }>(`/api/homebook/deadlines/${id}`, { method: 'DELETE' }),
  createHomeNote: (payload: Partial<HomeNote>) =>
    request<{ note: HomeNote }>('/api/homebook/notes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateHomeNote: (id: number, payload: Partial<HomeNote>) =>
    request<{ note: HomeNote }>(`/api/homebook/notes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteHomeNote: (id: number) =>
    request<{ ok: boolean }>(`/api/homebook/notes/${id}`, { method: 'DELETE' }),
  createChecklist: (payload: { title: string; emoji?: string; description?: string }) =>
    request<{ checklist: Checklist }>('/api/homebook/checklists', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteChecklist: (id: number) =>
    request<{ ok: boolean }>(`/api/homebook/checklists/${id}`, { method: 'DELETE' }),
  resetChecklist: (id: number) =>
    request<{ ok: boolean }>(`/api/homebook/checklists/${id}/reset`, { method: 'POST' }),
  addChecklistItem: (checklistId: number, payload: { label: string; section?: string }) =>
    request<{ item: ChecklistItem }>(`/api/homebook/checklists/${checklistId}/items`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateChecklistItem: (
    itemId: number,
    payload: Partial<Pick<ChecklistItem, 'label' | 'section' | 'checked'>>
  ) =>
    request<{ ok: boolean }>(`/api/homebook/checklist-items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteChecklistItem: (itemId: number) =>
    request<{ ok: boolean }>(`/api/homebook/checklist-items/${itemId}`, { method: 'DELETE' }),

  // Energy tracking & tariff optimizer
  getEnergyAnalytics: (params?: {
    from?: string;
    to?: string;
    hcRanges?: string;
    shiftPct?: number;
    redReductionPct?: number;
    powerKva?: number;
    bonusDay?: number;
    pricingMode?: 'current' | 'historical';
  }) => {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.hcRanges) qs.set('hcRanges', params.hcRanges);
    if (params?.shiftPct !== undefined) qs.set('shiftPct', String(params.shiftPct));
    if (params?.redReductionPct !== undefined) qs.set('redReductionPct', String(params.redReductionPct));
    if (params?.powerKva !== undefined) qs.set('powerKva', String(params.powerKva));
    if (params?.bonusDay !== undefined) qs.set('bonusDay', String(params.bonusDay));
    if (params?.pricingMode) qs.set('pricingMode', params.pricingMode);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<EnergyAnalytics>(`/api/energy/analytics${suffix}`);
  },
  getEnergyLoadCurve: (params?: { date?: string; span?: 1 | 7; hcRanges?: string }) => {
    const qs = new URLSearchParams();
    if (params?.date) qs.set('date', params.date);
    if (params?.span) qs.set('span', String(params.span));
    if (params?.hcRanges) qs.set('hcRanges', params.hcRanges);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<EnergyLoadCurve>(`/api/energy/load-curve${suffix}`);
  },
  getEnergyTariffs: () => request<{ tariffs: EnergyTariff[] }>('/api/energy/tariffs'),
  createEnergyTariff: (payload: Partial<EnergyTariff> & { is_current?: boolean; enabled?: boolean }) =>
    request<{ tariff: EnergyTariff }>('/api/energy/tariffs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  setCurrentEnergyTariff: (id: number) =>
    request<{ ok: boolean }>(`/api/energy/tariffs/${id}/set-current`, { method: 'POST' }),
  deleteEnergyTariff: (id: number) =>
    request<{ ok: boolean }>(`/api/energy/tariffs/${id}`, { method: 'DELETE' }),
  importEnergyData: (content: string) =>
    request<{
      ok: boolean;
      summary: {
        kind: string;
        insertedReadings: number;
        insertedDays: number;
        dateFrom: string | null;
        dateTo: string | null;
        detectedUnit: string;
        stepMinutes: number;
      };
    }>('/api/energy/import', {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
  seedDemoEnergy: () =>
    request<{
      ok: boolean;
      summary: { insertedReadings: number; insertedDays: number };
    }>('/api/energy/seed-demo', { method: 'POST' }),
  clearEnergyData: (onlyDemo = false) =>
    request<{ ok: boolean }>(`/api/energy/data${onlyDemo ? '?onlyDemo=true' : ''}`, {
      method: 'DELETE',
    }),
  getEnergyApiConfig: () => request<EnergyApiConfig>('/api/energy/api-config'),
  saveEnergyApiConfig: (payload: {
    provider?: 'conso_api' | 'myelectricaldata';
    prm?: string;
    token?: string;
    hcRanges?: string;
    autoSync?: boolean;
  }) =>
    request<{ ok: boolean }>('/api/energy/api-config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  syncEnergyApi: (payload?: {
    provider?: 'conso_api' | 'myelectricaldata';
    prm?: string;
    token?: string;
    days?: number;
    autoSync?: boolean;
  }) =>
    request<{
      ok: boolean;
      result: {
        loadCurvePoints: number;
        dailyDays: number;
        pmaxDays: number;
        skippedWeeks?: number;
        partial?: boolean;
      };
    }>('/api/energy/sync-api', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
  syncTempoCalendar: () =>
    request<{ ok: boolean; result: { synced: number; source: string } }>('/api/energy/sync-tempo', {
      method: 'POST',
    }),

  // Furnishing & Interior Design
  getFurnishing: () =>
    request<{ items: FurnishingItem[]; constraints: Record<string, FurnishingConstraint> }>(
      '/api/furnishing'
    ),
  importFurnishingUrl: (url: string) =>
    request<{ preview: ImportedFurnishingPreview }>('/api/furnishing/import-url', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  saveFurnishingConstraints: (
    payload: { category: string } & FurnishingConstraint
  ) =>
    request<{ constraints: Record<string, FurnishingConstraint> }>('/api/furnishing/constraints', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  createFurnishingItem: (
    payload: Partial<
      Omit<FurnishingItem, 'id' | 'room_name' | 'added_by' | 'added_by_name' | 'created_at' | 'updated_at'>
    > & { title: string }
  ) =>
    request<{ item: FurnishingItem }>('/api/furnishing', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateFurnishingItem: (
    id: number,
    payload: Partial<
      Omit<FurnishingItem, 'id' | 'room_name' | 'added_by' | 'added_by_name' | 'created_at' | 'updated_at'>
    >
  ) =>
    request<{ item: FurnishingItem }>(`/api/furnishing/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteFurnishingItem: (id: number) =>
    request<{ ok: boolean }>(`/api/furnishing/${id}`, { method: 'DELETE' }),
};
