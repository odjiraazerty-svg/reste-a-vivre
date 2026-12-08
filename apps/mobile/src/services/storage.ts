import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ExpenseRecord,
  PocketType,
  DynamicPocketDefinition,
  RavPockets,
  PayFrequency,
  DailyIncomeRecord
} from '@rav/engine';

export type TrackingMode = 'POCKETS' | 'FREE';

export interface DailyClosureRecord {
  date: string; // YYYY-MM-DD (heure locale)
  allocatedDailyRav: number;
  totalSpent: number;
  surplusOrDeficit: number;
  mode: 'MANUAL' | 'AUTO_2359';
  closedAt: string;
}

export interface StoredUser {
  id: string;
  username?: string;
  email?: string;
  currency: string;
  weekendStrategy?: string;
  payFrequency?: PayFrequency;
  trackingMode?: TrackingMode;
  subscriptionTier?: string;
}

export interface UserProfileCalibration {
  netIncome: number;              // Revenu par paie (jour, semaine, quinzaine ou mois)
  fixedChargesTotal: number;      // Charges fixes mensuelles
  sanctuarySavings: number;       // Épargne sanctuarisée mensuelle
  payFrequency?: PayFrequency;    // DAILY | WEEKLY | BIWEEKLY | SEMI_MONTHLY | MONTHLY
  payDayOfMonth: number;          // 1-31 pour MONTHLY
  payDayOfWeek?: number;          // 0=Dim..6=Sam pour WEEKLY
  payAnchorDate?: string;         // YYYY-MM-DD pour BIWEEKLY / début rollover DAILY
  workingDaysPerMonth?: number;   // 20-31 pour DAILY (défaut 26)
  enableDailyRollover?: boolean;  // Report auto du surplus en mode DAILY (défaut true)
  fixedChargesProvision?: number; // Quote-part charges fixes par cycle
  savingsProvision?: number;      // Quote-part épargne par cycle
  weekendStrategy: 'DYNAMIC_WEIGHT' | 'WEEKEND_PACK' | 'ROLLOVER';
  dailyRav: number;
  monthlyRav: number;             // Budget disponible du cycle (RAVc)
  updatedAt: string;
}

const STORAGE_KEYS = {
  AUTH_TOKEN: '@rav_auth_token',
  CURRENT_USER: '@rav_current_user',
  USER_PROFILE: '@rav_user_profile',
  EXPENSES: '@rav_expenses_list',
  PENDING_SYNC: '@rav_pending_sync_queue',
  DYNAMIC_POCKETS: '@rav_dynamic_pockets',
  DAILY_INCOMES: '@rav_daily_incomes',
  DAILY_CLOSURES: '@rav_daily_closures',
  TRACKING_MODE: '@rav_tracking_mode',
  THEME_MODE: '@rav_theme_mode'
};

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export class StorageService {
  /**
   * Gestion Session Utilisateur & Token
   */
  public static async getAuthToken(): Promise<string | null> {
    return AsyncStorage.getItem(STORAGE_KEYS.AUTH_TOKEN);
  }

  public static async setAuthToken(token: string): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, token);
  }

  public static async getCurrentUser(): Promise<StoredUser | null> {
    const raw = await AsyncStorage.getItem(STORAGE_KEYS.CURRENT_USER);
    return raw ? JSON.parse(raw) : null;
  }

  public static async setCurrentUser(user: StoredUser): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(user));
  }

  public static async clearSession(): Promise<void> {
    await AsyncStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
    await AsyncStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
    await AsyncStorage.removeItem(STORAGE_KEYS.EXPENSES);
    await AsyncStorage.removeItem(STORAGE_KEYS.PENDING_SYNC);
    await AsyncStorage.removeItem(STORAGE_KEYS.DYNAMIC_POCKETS);
    await AsyncStorage.removeItem(STORAGE_KEYS.DAILY_INCOMES);
    await AsyncStorage.removeItem(STORAGE_KEYS.DAILY_CLOSURES);
  }

  public static async resetAllStorage(): Promise<void> {
    await AsyncStorage.clear();
  }

  /**
   * Enregistre instantanément une dépense en local (0 ms de latence réseau)
   */
  public static async saveExpenseLocally(params: {
    pocketKey: PocketType;
    amount: number;
    label?: string;
  }): Promise<ExpenseRecord> {
    const user = await this.getCurrentUser();
    const userId = user?.id || '7f83a1b2-c0e4-4d89-9821-654e99f81a02';

    const newExpense: ExpenseRecord = {
      id: generateUUID(),
      userId,
      pocketKey: params.pocketKey,
      cycleId: 'c123a1b2-c0e4-4d89-9821-654e99f81a01',
      amount: params.amount,
      date: new Date().toISOString().split('T')[0],
      label: params.label || '',
      clientSyncId: generateUUID(),
      createdAt: new Date()
    };

    // 1. Sauvegarde dans la liste locale des dépenses
    const existingStr = await AsyncStorage.getItem(STORAGE_KEYS.EXPENSES);
    const existingList: ExpenseRecord[] = existingStr ? JSON.parse(existingStr) : [];
    existingList.unshift(newExpense);
    await AsyncStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(existingList));

    // 2. Ajout dans la file de synchronisation PostgreSQL d'arrière-plan
    const pendingStr = await AsyncStorage.getItem(STORAGE_KEYS.PENDING_SYNC);
    const pendingQueue: ExpenseRecord[] = pendingStr ? JSON.parse(pendingStr) : [];
    pendingQueue.unshift(newExpense);
    await AsyncStorage.setItem(STORAGE_KEYS.PENDING_SYNC, JSON.stringify(pendingQueue));

    return newExpense;
  }

  public static async getLocalExpenses(): Promise<ExpenseRecord[]> {
    const str = await AsyncStorage.getItem(STORAGE_KEYS.EXPENSES);
    return str ? JSON.parse(str) : [];
  }

  /**
   * Fusionne les dépenses récupérées depuis la base distante PostgreSQL avec le cache local
   * sans perdre les dépenses locales non encore synchronisées et sans doublons.
   */
  public static async mergeRemoteExpenses(remoteExpenses: ExpenseRecord[]): Promise<ExpenseRecord[]> {
    const existingList = await this.getLocalExpenses();
    const pendingQueue = await this.getPendingSyncQueue();
    const pendingKeys = new Set(
      pendingQueue.flatMap(e => [e.id, e.clientSyncId].filter(Boolean))
    );

    const byKey = new Map<string, ExpenseRecord>();

    // 1. D'abord les dépenses distantes (source de vérité serveur)
    for (const remote of remoteExpenses) {
      const key = remote.clientSyncId || remote.id;
      byKey.set(key, remote);
    }

    // 2. Conserver les dépenses locales en attente de synchro (ou créées hors-ligne)
    for (const local of existingList) {
      const key = local.clientSyncId || local.id;
      if (!byKey.has(key) && (pendingKeys.has(local.id) || pendingKeys.has(local.clientSyncId))) {
        byKey.set(key, local);
      }
    }

    const merged = Array.from(byKey.values()).sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    await AsyncStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(merged));
    return merged;
  }

  /**
   * Met à jour une dépense existante en local
   */
  public static async updateExpenseLocally(
    id: string,
    updates: {
      amount?: number;
      pocketKey?: string;
      label?: string;
      date?: string;
    }
  ): Promise<ExpenseRecord | null> {
    const existingStr = await AsyncStorage.getItem(STORAGE_KEYS.EXPENSES);
    const list: ExpenseRecord[] = existingStr ? JSON.parse(existingStr) : [];
    const index = list.findIndex(e => e.id === id || e.clientSyncId === id);
    if (index === -1) return null;

    list[index] = {
      ...list[index],
      ...updates
    };

    await AsyncStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(list));
    return list[index];
  }

  /**
   * Supprime une dépense localement
   */
  public static async deleteExpenseLocally(id: string): Promise<boolean> {
    const existingStr = await AsyncStorage.getItem(STORAGE_KEYS.EXPENSES);
    const list: ExpenseRecord[] = existingStr ? JSON.parse(existingStr) : [];
    const filtered = list.filter(e => e.id !== id && e.clientSyncId !== id);
    await AsyncStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(filtered));
    return true;
  }

  public static async getPendingSyncQueue(): Promise<ExpenseRecord[]> {
    const str = await AsyncStorage.getItem(STORAGE_KEYS.PENDING_SYNC);
    return str ? JSON.parse(str) : [];
  }

  public static async clearPendingSyncQueue(): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEYS.PENDING_SYNC, JSON.stringify([]));
  }

  public static async getLocalPockets(): Promise<DynamicPocketDefinition[]> {
    const str = await AsyncStorage.getItem(STORAGE_KEYS.DYNAMIC_POCKETS);
    if (!str) {
      const defaults = RavPockets.getDefaultPockets();
      await AsyncStorage.setItem(STORAGE_KEYS.DYNAMIC_POCKETS, JSON.stringify(defaults));
      return defaults;
    }
    return JSON.parse(str);
  }

  public static async saveLocalPockets(pockets: DynamicPocketDefinition[]): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEYS.DYNAMIC_POCKETS, JSON.stringify(pockets));
  }

  /**
   * Gestion de la calibration des flux (Revenus, Charges fixes, Épargne, RAVq)
   */
  public static async getProfileCalibration(): Promise<UserProfileCalibration | null> {
    const raw = await AsyncStorage.getItem(STORAGE_KEYS.USER_PROFILE);
    return raw ? JSON.parse(raw) : null;
  }

  public static async saveProfileCalibration(calibration: UserProfileCalibration): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(calibration));
  }

  /**
   * Gestion des Encaissements Journaliers Multiples (Mode Payé par Jour — 100% Argent Réel)
   */
  public static async getDailyIncomes(): Promise<DailyIncomeRecord[]> {
    const raw = await AsyncStorage.getItem(STORAGE_KEYS.DAILY_INCOMES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed;
    }
    // Migration transparente de l'ancien format objet { [date]: record } vers un tableau
    if (parsed && typeof parsed === 'object') {
      const migrated: DailyIncomeRecord[] = Object.values(parsed)
        .filter((item: any) => item && item.date && Number(item.amount) > 0)
        .map((item: any) => ({
          id: item.id || generateUUID(),
          date: String(item.date).split('T')[0],
          amount: Number(item.amount) || 0,
          note: item.note || '',
          clientSyncId: item.clientSyncId || item.id || generateUUID(),
          createdAt: item.createdAt || item.updatedAt || new Date().toISOString()
        }));
      await AsyncStorage.setItem(STORAGE_KEYS.DAILY_INCOMES, JSON.stringify(migrated));
      return migrated;
    }
    return [];
  }

  public static async addDailyIncomeLocally(
    date: string,
    amount: number,
    note: string = ''
  ): Promise<DailyIncomeRecord> {
    const list = await this.getDailyIncomes();
    const id = generateUUID();
    const record: DailyIncomeRecord = {
      id,
      date,
      amount: Math.max(0, Number(amount) || 0),
      note,
      clientSyncId: id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    const nextList = [record, ...list];
    await AsyncStorage.setItem(STORAGE_KEYS.DAILY_INCOMES, JSON.stringify(nextList));
    return record;
  }

  public static async deleteDailyIncomeLocally(id: string): Promise<DailyIncomeRecord[]> {
    const list = await this.getDailyIncomes();
    const filtered = list.filter(item => item.id !== id && item.clientSyncId !== id);
    await AsyncStorage.setItem(STORAGE_KEYS.DAILY_INCOMES, JSON.stringify(filtered));
    return filtered;
  }

  public static async mergeRemoteDailyIncomes(
    remoteList: DailyIncomeRecord[]
  ): Promise<DailyIncomeRecord[]> {
    const localList = await this.getDailyIncomes();
    const byKey = new Map<string, DailyIncomeRecord>();

    for (const local of localList) {
      const key = local.clientSyncId || local.id;
      byKey.set(key, local);
    }

    for (const item of remoteList) {
      if (!item?.date || Number(item.amount) <= 0) continue;
      const key = item.clientSyncId || item.id || `${item.date}_${item.amount}`;
      byKey.set(key, {
        id: item.id || key,
        date: String(item.date).split('T')[0],
        amount: Math.max(0, Number(item.amount) || 0),
        note: item.note || '',
        clientSyncId: item.clientSyncId || item.id || key,
        createdAt: item.createdAt || item.updatedAt || new Date().toISOString(),
        updatedAt: item.updatedAt
      });
    }

    const merged = Array.from(byKey.values()).sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });

    await AsyncStorage.setItem(STORAGE_KEYS.DAILY_INCOMES, JSON.stringify(merged));
    return merged;
  }

  /**
   * Gestion du Thème (Fond Blanc ou Nuit)
   */
  public static async getThemeMode(): Promise<'dark' | 'light'> {
    const mode = await AsyncStorage.getItem(STORAGE_KEYS.THEME_MODE);
    return mode === 'light' ? 'light' : 'dark';
  }

  public static async setThemeMode(mode: 'dark' | 'light'): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEYS.THEME_MODE, mode);
  }

  /**
   * Gestion du Mode de suivi des dépenses (Poches guidées ou Saisie libre)
   */
  public static async getTrackingMode(): Promise<TrackingMode> {
    const mode = await AsyncStorage.getItem(STORAGE_KEYS.TRACKING_MODE);
    if (mode === 'FREE' || mode === 'POCKETS') return mode;
    const user = await this.getCurrentUser();
    return user?.trackingMode === 'FREE' ? 'FREE' : 'POCKETS';
  }

  public static async setTrackingMode(mode: TrackingMode): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEYS.TRACKING_MODE, mode);
    const user = await this.getCurrentUser();
    if (user) {
      await this.setCurrentUser({ ...user, trackingMode: mode });
    }
  }

  /**
   * Gestion des Clôtures Journalières (Manuelle 20h30 ou Automatique à 23h59 heure locale)
   */
  public static async getDailyClosures(): Promise<Record<string, DailyClosureRecord>> {
    const raw = await AsyncStorage.getItem(STORAGE_KEYS.DAILY_CLOSURES);
    return raw ? JSON.parse(raw) : {};
  }

  public static async saveDailyClosure(record: DailyClosureRecord): Promise<void> {
    const map = await this.getDailyClosures();
    map[record.date] = record;
    await AsyncStorage.setItem(STORAGE_KEYS.DAILY_CLOSURES, JSON.stringify(map));
  }
}
