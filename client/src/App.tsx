import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from './api/client';
import type {
  HomeBookData,
  NavTab,
  Recipe,
  Room,
  ShoppingItem,
  ShoppingList,
  StockItem,
  Summary,
  Task,
  User,
} from './types';
import { Layout } from './components/Layout';
import { TaskModal } from './components/TaskModal';
import { SetupPage } from './pages/SetupPage';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { FloorPlanPage } from './pages/FloorPlanPage';
import { TasksPage } from './pages/TasksPage';
import { HistoryPage } from './pages/HistoryPage';
import { RecipesPage } from './pages/RecipesPage';
import { ShoppingPage } from './pages/ShoppingPage';
import { StocksPage } from './pages/StocksPage';
import { HomeBookPage } from './pages/HomeBookPage';
import { SettingsPage } from './pages/SettingsPage';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [householdName, setHouseholdName] = useState('Chez Ben');

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [selectedRoomId, setSelectedRoomId] = useState<string>('cuisine');

  // Shared domain state
  const [users, setUsers] = useState<User[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [shoppingLists, setShoppingLists] = useState<ShoppingList[]>([]);
  const [shoppingItems, setShoppingItems] = useState<ShoppingItem[]>([]);
  const [stocks, setStocks] = useState<StockItem[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [defaultServings, setDefaultServings] = useState<number>(2);
  const [homeBook, setHomeBook] = useState<HomeBookData>({
    deadlines: [],
    notes: [],
    checklists: [],
  });

  // Modal & toast state
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [modalDefaultRoom, setModalDefaultRoom] = useState<string | undefined>(undefined);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3400);
  }, []);

  const refreshAll = useCallback(async () => {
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
      setDefaultServings(recipesRes.defaultServings);
      setHomeBook(homeBookRes);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
      }
    }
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

  // Load household data once authenticated + gentle auto-refresh
  useEffect(() => {
    if (!user) return;
    refreshAll();
    const onFocus = () => refreshAll();
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(refreshAll, 30000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(timer);
    };
  }, [user, refreshAll]);

  function handleNavigate(tab: NavTab, roomId?: string) {
    if (roomId) setSelectedRoomId(roomId);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleCompleteTask(task: Task, doneByUserId?: number) {
    try {
      await api.completeTask(task.id, doneByUserId ? { user_id: doneByUserId } : undefined);
      showToast(`« ${task.title} » validée !`);
      await refreshAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur lors de la validation');
    }
  }

  async function handleSnoozeTask(task: Task, days: number) {
    try {
      await api.snoozeTask(task.id, days);
      showToast(`« ${task.title} » reportée de ${days} jours.`);
      await refreshAll();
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
    await refreshAll();
  }

  async function handleDeleteTask(id: number) {
    await api.deleteTask(id);
    showToast('Tâche supprimée.');
    await refreshAll();
  }

  async function handleDefaultServingsChange(servings: number) {
    setDefaultServings(servings);
    try {
      const res = await api.setDefaultServings(servings);
      setDefaultServings(res.defaultServings);
    } catch {
      // keep optimistic value
    }
  }

  async function handleLogout() {
    await api.logout();
    setUser(null);
    setActiveTab('dashboard');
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
  const menuCount = recipes.filter((r) => r.in_menu).length;
  const shoppingCount = summary?.uncheckedShopping ?? 0;
  const lowStockCount = summary?.lowStockCount ?? 0;
  const upcomingDeadlinesCount = summary?.upcomingDeadlinesCount ?? 0;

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
      {activeTab === 'dashboard' && summary && (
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
      )}

      {activeTab === 'plan' && (
        <FloorPlanPage
          rooms={rooms}
          tasks={tasks}
          users={users}
          selectedRoomId={selectedRoomId}
          onSelectRoom={setSelectedRoomId}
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
          onDataChanged={refreshAll}
          onToast={showToast}
        />
      )}

      {activeTab === 'recipes' && (
        <RecipesPage
          recipes={recipes}
          defaultServings={defaultServings}
          shoppingLists={shoppingLists}
          stocks={stocks}
          onRefresh={refreshAll}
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
          onRefresh={refreshAll}
          onToast={showToast}
        />
      )}

      {activeTab === 'stocks' && (
        <StocksPage
          items={stocks}
          rooms={rooms}
          onRefresh={refreshAll}
          onToast={showToast}
        />
      )}

      {activeTab === 'homebook' && (
        <HomeBookPage data={homeBook} onRefresh={refreshAll} onToast={showToast} />
      )}

      {activeTab === 'settings' && (
        <SettingsPage
          currentUser={user}
          users={users}
          onUsersChanged={refreshAll}
          onHouseholdNameChanged={setHouseholdName}
          onToast={showToast}
        />
      )}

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

      {/* Subtle toast feedback */}
      {toast && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 bg-[#1F2421] text-white text-xs sm:text-sm font-medium px-4 py-3 rounded-xl shadow-lg max-w-sm">
          {toast}
        </div>
      )}
    </Layout>
  );
}
