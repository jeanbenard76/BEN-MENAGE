import { useEffect, useState, type ReactNode } from 'react';
import {
  BookMarked,
  CheckSquare,
  ChefHat,
  History,
  Home,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Map,
  Package,
  Settings,
  ShoppingCart,
  Sofa,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import type { NavTab, User } from '../types';
import { getInitials } from '../utils/format';
import { useModalBehavior } from '../utils/ui';

interface LayoutProps {
  activeTab: NavTab;
  onChangeTab: (tab: NavTab) => void;
  user: User;
  householdName: string;
  overdueCount: number;
  menuCount: number;
  shoppingCount: number;
  lowStockCount: number;
  upcomingDeadlinesCount: number;
  onLogout: () => void;
  children: ReactNode;
}

export function Layout({
  activeTab,
  onChangeTab,
  user,
  householdName,
  overdueCount,
  menuCount,
  shoppingCount,
  lowStockCount,
  upcomingDeadlinesCount,
  onLogout,
  children,
}: LayoutProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  useModalBehavior(() => setMoreOpen(false), moreOpen);
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );

  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => setIsOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const navItems: Array<{
    id: NavTab;
    label: string;
    mobileLabel: string;
    icon: typeof LayoutDashboard;
    badge?: number;
    badgeTone?: 'red' | 'sage' | 'amber';
  }> = [
    {
      id: 'dashboard',
      label: 'Tableau de bord',
      mobileLabel: 'Accueil',
      icon: LayoutDashboard,
    },
    {
      id: 'plan',
      label: 'Plan de l’appart',
      mobileLabel: 'Plan',
      icon: Map,
    },
    {
      id: 'tasks',
      label: 'Tâches ménagères',
      mobileLabel: 'Tâches',
      icon: CheckSquare,
      badge: overdueCount > 0 ? overdueCount : undefined,
      badgeTone: 'red',
    },
    {
      id: 'history',
      label: 'Historique',
      mobileLabel: 'Historique',
      icon: History,
    },
    {
      id: 'recipes',
      label: 'Recettes & Menus',
      mobileLabel: 'Recettes',
      icon: ChefHat,
      badge: menuCount > 0 ? menuCount : undefined,
      badgeTone: 'sage',
    },
    {
      id: 'shopping',
      label: 'Listes de courses',
      mobileLabel: 'Courses',
      icon: ShoppingCart,
      badge: shoppingCount > 0 ? shoppingCount : undefined,
      badgeTone: 'sage',
    },
    {
      id: 'stocks',
      label: 'Stocks & Essentiels',
      mobileLabel: 'Stocks',
      icon: Package,
      badge: lowStockCount > 0 ? lowStockCount : undefined,
      badgeTone: 'amber',
    },
    {
      id: 'homebook',
      label: 'Carnet & Checklists',
      mobileLabel: 'Carnet',
      icon: BookMarked,
      badge: upcomingDeadlinesCount > 0 ? upcomingDeadlinesCount : undefined,
      badgeTone: 'amber',
    },
    {
      id: 'furnishing',
      label: 'Aménagement',
      mobileLabel: 'Aménag.',
      icon: Sofa,
    },
    {
      id: 'energy',
      label: 'Suivi Énergie',
      mobileLabel: 'Énergie',
      icon: Zap,
    },
    {
      id: 'settings',
      label: 'Rappels & Réglages',
      mobileLabel: 'Réglages',
      icon: Settings,
    },
  ];

  const navSections: Array<{
    title?: string;
    items: NavTab[];
  }> = [
    {
      items: ['dashboard'],
    },
    {
      title: 'Maison & Ménage',
      items: ['tasks', 'plan', 'history'],
    },
    {
      title: 'Cuisine & Courses',
      items: ['shopping', 'recipes', 'stocks'],
    },
    {
      title: 'Logement & Gestion',
      items: ['furnishing', 'energy', 'homebook', 'settings'],
    },
  ];

  const navById = new globalThis.Map(navItems.map((n) => [n.id, n]));

  // 4 primary daily thumb tabs + "Plus" grouped drawer for the remaining 6 pages
  const mobilePrimaryIds: NavTab[] = ['dashboard', 'tasks', 'shopping', 'recipes'];
  const mobilePrimaryItems = mobilePrimaryIds
    .map((id) => navById.get(id)!)
    .filter(Boolean);

  const mobileMoreGroups: Array<{ title: string; items: NavTab[] }> = [
    { title: 'Maison & Placards', items: ['plan', 'stocks', 'history'] },
    { title: 'Logement & Réglages', items: ['furnishing', 'energy', 'homebook', 'settings'] },
  ];
  const mobileMoreIds: NavTab[] = mobileMoreGroups.flatMap((g) => g.items);

  const isMoreActive = mobileMoreIds.includes(activeTab);
  const moreAlertsCount = lowStockCount + upcomingDeadlinesCount;

  const badgeColors = {
    red: 'bg-[#C84B4B] text-white',
    sage: 'bg-[#3D7A5E] text-white',
    amber: 'bg-[#D4942A] text-white',
  };

  function handleMobileNav(tab: NavTab) {
    setMoreOpen(false);
    onChangeTab(tab);
  }

  return (
    <div className="min-h-[100dvh] flex flex-col lg:flex-row bg-[#FAF8F5] overflow-x-clip">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-[#EAE4DC]">
        {/* Brand */}
        <div className="px-5 py-5 border-b border-[#F1ECE5] flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#3D7A5E] text-white flex items-center justify-center shadow-sm">
            <Home className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-serif-display font-bold text-lg text-[#1F2421] leading-tight">
              Ben’Ménage
            </div>
            <div className="text-xs text-[#6B746E] truncate">{householdName}</div>
          </div>
        </div>

        {/* Navigation links grouped by natural daily workflow */}
        <nav className="flex-1 px-3 py-3.5 space-y-4 overflow-y-auto">
          {navSections.map((section, sIdx) => (
            <div key={section.title || `sec-${sIdx}`} className="space-y-1">
              {section.title && (
                <div className="px-3.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#959E98]">
                  {section.title}
                </div>
              )}
              {section.items.map((tabId) => {
                const item = navById.get(tabId);
                if (!item) return null;
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChangeTab(item.id)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                      active
                        ? 'bg-[#EEF5F1] text-[#24533E] font-semibold'
                        : 'text-[#4C554F] hover:bg-[#FAF8F5] hover:text-[#1F2421]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon
                        className={`w-[18px] h-[18px] ${
                          active ? 'text-[#3D7A5E]' : 'text-[#7A837D]'
                        }`}
                      />
                      {item.label}
                    </span>
                    {item.badge !== undefined && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          badgeColors[item.badgeTone || 'sage']
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* User footer */}
        <div className="p-3.5 border-t border-[#F1ECE5]">
          <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl bg-[#FAF8F5]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-8 h-8 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                style={{ backgroundColor: user.avatar_color }}
              >
                {getInitials(user.name)}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#1F2421] truncate">{user.name}</div>
                <div className="text-[11px] text-[#7A837D] truncate">{user.email}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Se déconnecter"
              className="p-1.5 rounded-lg text-[#7A837D] hover:text-[#B93838] hover:bg-[#FDECEC] transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile top bar — clean, safe-area aware & shows active screen context */}
      <header className="lg:hidden sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-[#EAE4DC] px-4 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => handleMobileNav('dashboard')}
          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-[#3D7A5E] text-white flex items-center justify-center shrink-0 shadow-xs">
            <Home className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="font-serif-display font-bold text-base text-[#1F2421] leading-tight truncate">
              {activeTab === 'dashboard' ? 'Ben’Ménage' : navById.get(activeTab)?.label || 'Ben’Ménage'}
            </div>
            <div className="text-[11px] text-[#6B746E] leading-tight truncate">
              {activeTab === 'dashboard' ? householdName : `Ben’Ménage · ${householdName}`}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleMobileNav('plan')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
              activeTab === 'plan'
                ? 'bg-[#3D7A5E] text-white border-[#3D7A5E]'
                : 'bg-[#FAF8F5] text-[#2E3530] border-[#E5DFD6]'
            }`}
          >
            <Map className="w-3.5 h-3.5" />
            Plan
          </button>
        </div>
      </header>

      {/* Main content area */}
      <main className="flex-1 lg:pl-64 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-10 min-w-0">
        {isOffline && (
          <div className="bg-[#FEF5E7] border-b border-[#F2DCBA] px-4 py-2 text-xs font-semibold text-[#8E5B13] flex items-center justify-center gap-2">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>Mode hors-ligne — consultation des données en cache</span>
          </div>
        )}
        <div className="max-w-6xl mx-auto px-3.5 sm:px-6 lg:px-8 py-3.5 sm:py-7">{children}</div>
      </main>

      {/* Mobile "Plus" slide-up bottom sheet drawer */}
      {moreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] flex items-end"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="animate-sheet-up w-full max-h-[85dvh] overflow-y-auto bg-white rounded-t-3xl border-t border-[#EAE4DC] shadow-2xl px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Grab handle + header */}
            <div className="flex flex-col items-center">
              <div className="w-10 h-1 rounded-full bg-[#DDD6CC] mb-3" />
              <div className="w-full flex items-center justify-between px-1">
                <span className="font-serif-display font-bold text-base text-[#1F2421]">
                  Tout Ben’Ménage
                </span>
                <button
                  type="button"
                  onClick={() => setMoreOpen(false)}
                  className="p-1.5 rounded-xl text-[#6B746E] hover:bg-[#F5F2EC] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Grouped 2-column comfortable menu cards */}
            <div className="space-y-3.5">
              {mobileMoreGroups.map((group) => (
                <div key={group.title} className="space-y-2">
                  <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-[#959E98]">
                    {group.title}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {group.items.map((tabId) => {
                      const item = navById.get(tabId);
                      if (!item) return null;
                      const Icon = item.icon;
                      const active = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleMobileNav(item.id)}
                          className={`flex items-center justify-between gap-2 p-3 rounded-2xl border text-left active:scale-[0.98] transition cursor-pointer ${
                            active
                              ? 'bg-[#EEF5F1] border-[#3D7A5E] text-[#24533E]'
                              : 'bg-[#FAF8F5] border-[#EAE4DC] text-[#1F2421] active:bg-[#EFEAE2]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Icon
                              className={`w-4.5 h-4.5 shrink-0 ${
                                active ? 'text-[#3D7A5E]' : 'text-[#5D6660]'
                              }`}
                            />
                            <span className="text-xs font-semibold leading-tight">
                              {item.label}
                            </span>
                          </div>
                          {item.badge !== undefined && (
                            <span
                              className={`shrink-0 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                                badgeColors[item.badgeTone || 'amber']
                              }`}
                            >
                              {item.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Account & Logout footer */}
            <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#F1ECE5] px-1">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-9 h-9 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                  style={{ backgroundColor: user.avatar_color }}
                >
                  {getInitials(user.name)}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#1F2421] truncate">{user.name}</div>
                  <div className="text-[11px] text-[#7A837D] truncate">{user.email}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onLogout();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FDECEC] text-[#B93838] text-xs font-semibold cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Déconnexion
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile bottom tab bar (5 spacious thumb tabs) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-[#EAE4DC] px-1.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className="grid grid-cols-5 gap-1 max-w-lg mx-auto">
          {mobilePrimaryItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id && !moreOpen;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleMobileNav(item.id)}
                className={`relative flex flex-col items-center justify-center py-1.5 rounded-xl transition cursor-pointer ${
                  active ? 'text-[#3D7A5E]' : 'text-[#6B746E]'
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" />
                  {item.badge !== undefined && (
                    <span
                      className={`absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold flex items-center justify-center ${
                        badgeColors[item.badgeTone || 'sage']
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
                <span className={`text-[10px] mt-0.5 ${active ? 'font-bold' : 'font-medium'}`}>
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}

          {/* 5th tab: Plus */}
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            className={`relative flex flex-col items-center justify-center py-1.5 rounded-xl transition cursor-pointer ${
              moreOpen || isMoreActive ? 'text-[#3D7A5E]' : 'text-[#6B746E]'
            }`}
          >
            <div className="relative">
              <LayoutGrid className="w-5 h-5" />
              {moreAlertsCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold flex items-center justify-center bg-[#D4942A] text-white">
                  {moreAlertsCount}
                </span>
              )}
            </div>
            <span
              className={`text-[10px] mt-0.5 ${
                moreOpen || isMoreActive ? 'font-bold' : 'font-medium'
              }`}
            >
              Plus
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
}
