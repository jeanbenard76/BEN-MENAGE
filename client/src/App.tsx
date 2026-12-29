import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api/client';
import type {
  HomeBookData,
  MenuEntry,
  NavTab,
  Recipe,
  Room,
  ShoppingItem,
  ShoppingList,
  StockItem,
  Summary,
  Task,
  ToastAction,
  User,
} from './types';
import { Layout } from './components/Layout';
import { TaskModal } from './components/TaskModal';
import { SetupPage } from './pages/SetupPage';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';

// Lazy-loaded pages for faster initial bundle & navigation
const FloorPlanPage = lazy(() =>
  import('./pages/FloorPlanPage').then((m) => ({ default: m.FloorPlanPage }))
);
const TasksPage = lazy(() =>
  import('./pages/TasksPage').then((m) => ({ default: m.TasksPage }))
);
const HistoryPage = lazy(() =>
  import('./pages/HistoryPage').then((m) => ({ default: m.HistoryPage }))
);
const RecipesPage = lazy(() =>
  import('./pages/RecipesPage').then((m) => ({ default: m.RecipesPage }))
);
const ShoppingPage = lazy(() =>
  import('./pages/ShoppingPage').then((m) => ({ default: m.ShoppingPage }))
);
const StocksPage = lazy(() =>
  import('./pages/StocksPage').then((m) => ({ default: m.StocksPage }))
);
const HomeBookPage = lazy(() =>
  import('./pages/HomeBookPage').then((m) => ({ default: m.HomeBookPage }))
);
const FurnishingPage = lazy(() =>
  import('./pages/FurnishingPage').then((m) => ({ default: m.FurnishingPage }))
);
const EnergyPage = lazy(() =>
  import('./pages/EnergyPage').then((m) => ({ default: m.EnergyPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

const VALID_TABS: NavTab[] = [
  'dashboard',
  'plan',
  'tasks',
  'history',
  'recipes',
  'shopping',
  'stocks',
  'homebook',
  'furnishing',
  'energy',
  'settings',
];

function parseHashRoute(): { tab: NavTab; roomId?: string } {
  const raw = window.location.hash.replace(/^#\/?/, '');
  if (!raw) return { tab: 'dashboard' };
  const [tabPart, queryPart] = raw.split('?');
  const tab = VALID_TABS.includes(tabPart as NavTab) ? (tabPart as NavTab) : 'dashboard';
  const params = new URLSearchParams(queryPart || '');
  const roomId = params.get('room') || undefined;
  return { tab, roomId };
}

function buildHashRoute(tab: NavTab, roomId?: string): string {
  if (tab === 'plan' && roomId) return `#plan?room=${encodeURIComponent(roomId)}`;
  return `#${tab}`;
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [householdName, setHouseholdName] = useState('Chez Ben');
  const [loadError, setLoadError] = useState<string | null>(null);

  const initialRoute = parseHashRoute();
  const [activeTab, setActiveTab] = useState<NavTab>(initialRoute.tab);
  const [selectedRoomId, setSelectedRoomId] = useState<string>(initialRoute.roomId || 'cuisine');

  // Shared domain state
  const [users, setUsers] = useState<User[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [shoppingLists, setShoppingLists] = useState<ShoppingList[]>([]);
  const [shoppingItems, setShoppingItems] = useState<ShoppingItem[]>([]);
  const [stocks, setStocks] = useState<StockItem[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [menuEntries, setMenuEntries] = useState<MenuEntry[]>([]);
  const [defaultServings, setDefaultServings] = useState<number>(2);
  const [homeBook, setHomeBook] = useState<HomeBookData>({
    deadlines: [],
    notes: [],
    checklists: [],
  });
  const [furnishingRefreshSignal, setFurnishingRefreshSignal] = useState(0);

  // Modal & toast state
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [modalDefaultRoom, setModalDefaultRoom] = useState<string | undefined>(undefined);
  const [toast, setToast] = useState<{ msg: string; action?: ToastAction } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastFullRefreshRef = useRef<number>(0);
  const lastTopicRefreshRef = useRef<Record<string, number>>({});

  const showToast = useCallback((msg: string, action?: ToastAction) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ msg, action });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, action ? 5500 : 3400);
  }, []);

  // Targeted refresh functions to avoid 8-request fan-out on every micro-click
  const refreshTasks = useCallback(async () => {
    lastTopicRefreshRef.current.tasks = Date.now();
    const [tasksRes, summaryRes, roomsRes] = await Promise.all([
      api.getTasks(),
      api.getSummary(),
      api.getRooms(),
    ]);
    setTasks(tasksRes.tasks);
    setSummary(summaryRes);
    setRooms(roomsRes.rooms);
  }, []);

  const refreshShopping = useCallback(async () => {
    lastTopicRefreshRef.current.shopping = Date.now();
    const [shoppingRes, summaryRes, stocksRes] = await Promise.all([
      api.getShopping(),
      api.getSummary(),
      api.getStocks(),
    ]);
    setShoppingLists(shoppingRes.lists);
    setShoppingItems(shoppingRes.items);
    setSummary(summaryRes);
    setStocks(stocksRes.items);
  }, []);

  const refreshStocks = useCallback(async () => {
    lastTopicRefreshRef.current.stocks = Date.now();
    const [stocksRes, shoppingRes, summaryRes] = await Promise.all([
      api.getStocks(),
      api.getShopping(),
      api.getSummary(),
    ]);
    setStocks(stocksRes.items);
    setShoppingLists(shoppingRes.lists);
    setShoppingItems(shoppingRes.items);
    setSummary(summaryRes);
  }, []);

  const refreshRecipes = useCallback(async () => {
    lastTopicRefreshRef.current.recipes = Date.now();
    const [recipesRes, shoppingRes] = await Promise.all([api.getRecipes(), api.getShopping()]);
    setRecipes(recipesRes.recipes);
    setMenuEntries(recipesRes.menuEntries || []);
    setDefaultServings(recipesRes.defaultServings);
    setShoppingLists(shoppingRes.lists);
    setShoppingItems(shoppingRes.items);
  }, []);

  const refreshHomeBook = useCallback(async () => {
    lastTopicRefreshRef.current.homebook = Date.now();
    const [homeBookRes, summaryRes] = await Promise.all([api.getHomeBook(), api.getSummary()]);
    setHomeBook(homeBookRes);
    setSummary(summaryRes);
  }, []);

  const refreshUsers = useCallback(async () => {
    lastTopicRefreshRef.current.settings = Date.now();
    const [usersRes, authRes] = await Promise.all([api.getUsers(), api.getAuthStatus()]);
    setUsers(usersRes.users);
    if (authRes.user) setUser(authRes.user);
    if (authRes.householdName) setHouseholdName(authRes.householdName);
  }, []);

  const refreshAll = useCallback(async () => {
    lastFullRefreshRef.current = Date.now();
    try {
      const [
        usersRes,
        roomsRes,
        tasksRes,
        summaryRes,
        shoppingRes,
        stocksRes,
        recipesRes,
        homeBookRes,
      ] = await Promise.all([
        api.getUsers(),
        api.getRooms(),
        api.getTasks(),
        api.getSummary(),
        api.getShopping(),
        api.getStocks(),
        api.getRecipes(),
        api.getHomeBook(),
      ]);
      setUsers(usersRes.users);
      setRooms(roomsRes.rooms);
      setTasks(tasksRes.tasks);
      setSummary(summaryRes);
      setShoppingLists(shoppingRes.lists);
      setShoppingItems(shoppingRes.items);
      setStocks(stocksRes.items);
      setRecipes(recipesRes.recipes);
      setMenuEntries(recipesRes.menuEntries || []);
      setDefaultServings(recipesRes.defaultServings);
      setHomeBook(homeBookRes);
      setLoadError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
      } else {
        setLoadError(
          err instanceof Error ? err.message : 'Impossible de joindre le serveur Ben’Ménage.'
        );
      }
    }
  }, []);

  // Sync URL hash <-> activeTab (enables browser/Android Back button & refresh persistence)
  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseHashRoute();
      setActiveTab(parsed.tab);
      if (parsed.roomId) setSelectedRoomId(parsed.roomId);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Initial auth check
  useEffect(() => {
    api
      .getAuthStatus()
      .then((res) => {
        setNeedsSetup(res.needsSetup);
        setHouseholdName(res.householdName);
        setUser(res.user);
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => setBooting(false));
  }, []);

  // Load household data once authenticated + real-time SSE + visibility-aware fallback polling
  useEffect(() => {
    if (!user) return;
    refreshAll();

    // Real-time Server-Sent Events stream for instant couple sync (debounced to avoid local echo fan-out)
    let es: EventSource | null = null;
    const sseTimers: Record<string, number> = {};
    try {
      es = new EventSource('/api/events');
      es.addEventListener('change', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { topic?: string };
          const topic = data.topic;
          if (!topic) return;
          // Skip redundant immediate echo if this tab just refreshed the same topic (< 900ms ago)
          const lastLocal = lastTopicRefreshRef.current[topic] || 0;
          if (Date.now() - lastLocal < 900) return;

          if (sseTimers[topic]) window.clearTimeout(sseTimers[topic]);
          sseTimers[topic] = window.setTimeout(() => {
            delete sseTimers[topic];
            if (topic === 'shopping') void refreshShopping().catch(() => undefined);
            else if (topic === 'tasks') void refreshTasks().catch(() => undefined);
            else if (topic === 'stocks') void refreshStocks().catch(() => undefined);
            else if (topic === 'recipes') void refreshRecipes().catch(() => undefined);
            else if (topic === 'homebook') void refreshHomeBook().catch(() => undefined);
            else if (topic === 'furnishing') setFurnishingRefreshSignal((n) => n + 1);
            else if (topic === 'settings') void refreshUsers().catch(() => undefined);
          }, 250);
        } catch {
          // ignore malformed SSE event
        }
      });
    } catch {
      // Fallback to polling if EventSource unavailable
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFullRefreshRef.current > 15000) {
        void refreshAll();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Gentle fallback poll every 60s ONLY when tab is visible
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void refreshAll();
      }
    }, 60000);

    return () => {
      es?.close();
      Object.values(sseTimers).forEach((t) => window.clearTimeout(t));
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [
    user,
    refreshAll,
    refreshShopping,
    refreshTasks,
    refreshStocks,
    refreshRecipes,
    refreshHomeBook,
    refreshUsers,
  ]);

  function handleNavigate(tab: NavTab, roomId?: string) {
    if (roomId) setSelectedRoomId(roomId);
    setActiveTab(tab);
    const nextHash = buildHashRoute(tab, roomId);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleSelectRoom(roomId: string) {
    setSelectedRoomId(roomId);
    if (activeTab === 'plan') {
      const nextHash = buildHashRoute('plan', roomId);
      if (window.location.hash !== nextHash) {
        window.history.replaceState(null, '', nextHash);
      }
    }
  }

  async function handleCompleteTask(task: Task, doneByUserId?: number) {
    // Optimistic update for snappy feel
    const prevTasks = tasks;
    setTasks((cur) =>
      cur.map((t) => (t.id === task.id ? { ...t, status: 'ok', days_until_due: Math.max(1, t.interval_days) } : t))
    );
    try {
      const res = await api.completeTask(task.id, doneByUserId ? { user_id: doneByUserId } : undefined);
      setTasks((cur) => cur.map((t) => (t.id === task.id ? res.task : t)));
      showToast(
        `« ${task.title} » validée !`,
        res.logId
          ? {
              label: 'Annuler',
              onClick: async () => {
                try {
                  await api.deleteTaskLog(res.logId!);
                  showToast('Validation annulée.');
                  await refreshTasks();
                } catch {
                  showToast('Impossible d’annuler.');
                }
              },
            }
          : undefined
      );
      await refreshTasks();
    } catch (err) {
      setTasks(prevTasks);
      showToast(err instanceof Error ? err.message : 'Erreur lors de la validation');
    }
  }

  async function handleSnoozeTask(task: Task, days: number) {
    try {
      const res = await api.snoozeTask(task.id, days);
      setTasks((cur) => cur.map((t) => (t.id === task.id ? res.task : t)));
      showToast(`« ${task.title} » reportée de ${days} jour${days > 1 ? 's' : ''}.`);
      await refreshTasks();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur lors du report');
    }
  }

  function handleOpenCreateTask(roomId?: string) {
    setEditingTask(null);
    setModalDefaultRoom(roomId);
    setTaskModalOpen(true);
  }

  function handleOpenEditTask(task: Task) {
    setEditingTask(task);
    setModalDefaultRoom(task.room_id);
    setTaskModalOpen(true);
  }

  async function handleSaveTask(payload: Partial<Task>, existingId?: number) {
    if (existingId) {
      await api.updateTask(existingId, payload);
      showToast('Tâche mise à jour.');
    } else {
      await api.createTask(payload);
      showToast('Nouvelle tâche créée !');
    }
    await refreshTasks();
  }

  async function handleDeleteTask(id: number) {
    await api.deleteTask(id);
    showToast('Tâche supprimée.');
    await refreshTasks();
  }

  async function handleDefaultServingsChange(servings: number) {
    const prev = defaultServings;
    setDefaultServings(servings);
    try {
      const res = await api.setDefaultServings(servings);
      setDefaultServings(res.defaultServings);
    } catch {
      setDefaultServings(prev);
      showToast('Impossible de sauvegarder le nombre de personnes.');
    }
  }

  async function handleLogout() {
    await api.logout();
    try {
      navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_API_CACHE' });
      if ('caches' in window) {
        await Promise.all([
          caches.delete('benmenage-api-v1'),
          caches.delete('benmenage-api-v2'),
        ]);
      }
    } catch {
      // ignore cache cleanup error
    }
    setUser(null);
    setActiveTab('dashboard');
    window.location.hash = '#dashboard';
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 rounded-xl bg-[#3D7A5E]/15 border-2 border-[#3D7A5E] border-t-transparent animate-spin mx-auto mb-3" />
          <p className="text-xs font-medium text-[#6B746E]">Chargement de Ben’Ménage...</p>
        </div>
      </div>
    );
  }

  if (needsSetup) {
    return (
      <SetupPage
        onComplete={(createdUser, name) => {
          setNeedsSetup(false);
          setHouseholdName(name);
          setUser(createdUser);
        }}
      />
    );
  }

  if (!user) {
    return (
      <LoginPage
        householdName={householdName}
        onSuccess={(loggedInUser) => {
          setUser(loggedInUser);
        }}
      />
    );
  }

  const overdueCount = summary?.overdueCount ?? 0;
  const menuCount = menuEntries.length;
  const shoppingCount = summary?.uncheckedShopping ?? 0;
  const lowStockCount = summary?.lowStockCount ?? 0;
  const upcomingDeadlinesCount = summary?.upcomingDeadlinesCount ?? 0;

  const pageFallback = (
    <div className="py-16 flex flex-col items-center justify-center text-[#6B746E] gap-2">
      <div className="w-7 h-7 rounded-lg border-2 border-[#3D7A5E] border-t-transparent animate-spin" />
      <span className="text-xs">Chargement…</span>
    </div>
  );

  return (
    <Layout
      activeTab={activeTab}
      onChangeTab={(tab) => handleNavigate(tab)}
      user={user}
      householdName={householdName}
      overdueCount={overdueCount}
      menuCount={menuCount}
      shoppingCount={shoppingCount}
      lowStockCount={lowStockCount}
      upcomingDeadlinesCount={upcomingDeadlinesCount}
      onLogout={handleLogout}
    >
      {loadError && (
        <div className="mb-4 px-4 py-3 rounded-2xl bg-[#FDECEC] border border-[#F5C2C2] text-[#9A2C2C] text-xs sm:text-sm flex items-center justify-between gap-3">
          <span>Connexion au serveur interrompue : {loadError}</span>
          <button
            type="button"
            onClick={() => void refreshAll()}
            className="shrink-0 px-3 py-1.5 rounded-lg bg-white text-[#9A2C2C] font-semibold border border-[#F5C2C2] hover:bg-[#FFF5F5] cursor-pointer"
          >
            Réessayer
          </button>
        </div>
      )}

      {activeTab === 'dashboard' &&
        (summary ? (
          <DashboardPage
            user={user}
            users={users}
            rooms={rooms}
            tasks={tasks}
            summary={summary}
            onNavigate={handleNavigate}
            onCompleteTask={handleCompleteTask}
            onSnoozeTask={handleSnoozeTask}
            onEditTask={handleOpenEditTask}
            onCreateTask={handleOpenCreateTask}
          />
        ) : (
          pageFallback
        ))}

      <Suspense fallback={pageFallback}>
        {activeTab === 'plan' && (
          <FloorPlanPage
            rooms={rooms}
            tasks={tasks}
            users={users}
            selectedRoomId={selectedRoomId}
            onSelectRoom={handleSelectRoom}
            onCompleteTask={handleCompleteTask}
            onSnoozeTask={handleSnoozeTask}
            onEditTask={handleOpenEditTask}
            onCreateTask={handleOpenCreateTask}
          />
        )}

        {activeTab === 'tasks' && (
          <TasksPage
            rooms={rooms}
            tasks={tasks}
            users={users}
            onCompleteTask={handleCompleteTask}
            onSnoozeTask={handleSnoozeTask}
            onEditTask={handleOpenEditTask}
            onCreateTask={handleOpenCreateTask}
          />
        )}

        {activeTab === 'history' && (
          <HistoryPage
            users={users}
            rooms={rooms}
            onDataChanged={refreshTasks}
            onToast={showToast}
          />
        )}

        {activeTab === 'recipes' && (
          <RecipesPage
            recipes={recipes}
            menuEntries={menuEntries}
            defaultServings={defaultServings}
            shoppingLists={shoppingLists}
            stocks={stocks}
            onRefresh={refreshRecipes}
            onDefaultServingsChange={handleDefaultServingsChange}
            onGoToShopping={() => handleNavigate('shopping')}
            onGoToSettings={() => handleNavigate('settings')}
            onToast={showToast}
          />
        )}

        {activeTab === 'shopping' && (
          <ShoppingPage
            lists={shoppingLists}
            items={shoppingItems}
            onRefresh={refreshShopping}
            onToast={showToast}
          />
        )}

        {activeTab === 'stocks' && (
          <StocksPage
            items={stocks}
            rooms={rooms}
            onRefresh={refreshStocks}
            onToast={showToast}
          />
        )}

        {activeTab === 'homebook' && (
          <HomeBookPage data={homeBook} onRefresh={refreshHomeBook} onToast={showToast} />
        )}

        {activeTab === 'furnishing' && (
          <FurnishingPage
            rooms={rooms}
            refreshSignal={furnishingRefreshSignal}
            onToast={showToast}
          />
        )}

        {activeTab === 'energy' && <EnergyPage onToast={showToast} />}

        {activeTab === 'settings' && (
          <SettingsPage
            currentUser={user}
            users={users}
            onUsersChanged={refreshUsers}
            onHouseholdNameChanged={setHouseholdName}
            onToast={showToast}
          />
        )}
      </Suspense>

      {/* Task create / edit modal */}
      {taskModalOpen && (
        <TaskModal
          task={editingTask}
          defaultRoomId={modalDefaultRoom}
          rooms={rooms}
          users={users}
          onClose={() => setTaskModalOpen(false)}
          onSave={handleSaveTask}
          onDelete={handleDeleteTask}
        />
      )}

      {/* Subtle toast feedback with optional Undo action (safe-area & 360px aware) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-6 inset-x-3.5 sm:left-auto sm:right-6 z-50 bg-[#1F2421] text-white text-xs sm:text-sm font-medium px-4 py-3 rounded-2xl shadow-xl sm:max-w-sm flex items-center gap-3"
        >
          <span className="flex-1">{toast.msg}</span>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                const fn = toast.action?.onClick;
                setToast(null);
                fn?.();
              }}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-[#3D7A5E] hover:bg-[#2F634B] text-white text-xs font-bold cursor-pointer transition"
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </Layout>
  );
}
