import { Platform } from 'react-native';
import { StorageService, StoredUser } from './storage';

// URL de l'API Fastify en Production Cloud (Render.com + Neon.tech)
function resolveApiBaseUrl(): string {
  return 'https://reste-a-vivre.onrender.com/api/v1';
}

export const API_BASE_URL = resolveApiBaseUrl();

export interface AuthResponse {
  user: StoredUser;
  token: string;
}

export class ApiService {
  private static token: string | null = null;

  public static setAuthToken(token: string | null) {
    this.token = token;
  }

  public static async getAuthToken(): Promise<string | null> {
    if (this.token) return this.token;
    const stored = await StorageService.getAuthToken();
    if (stored) {
      this.token = stored;
      return stored;
    }
    return null;
  }

  /**
   * Connexion utilisateur (par Pseudo ou Email)
   */
  public static async login(identifier: string, password: string): Promise<AuthResponse> {
    const response = await fetch(`${API_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password })
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Identifiants incorrects');
    }

    this.token = data.token;
    await StorageService.setAuthToken(data.token);
    await StorageService.setCurrentUser(data.user);
    if (data.user?.trackingMode === 'FREE' || data.user?.trackingMode === 'POCKETS') {
      await StorageService.setTrackingMode(data.user.trackingMode);
    }

    return data;
  }

  /**
   * Création de compte (par Pseudo ou Email + Mode Poches/Libre)
   */
  public static async register(
    identifier: string,
    password: string,
    currency: string = 'EUR',
    initialPockets?: any[],
    trackingMode: 'POCKETS' | 'FREE' = 'POCKETS'
  ): Promise<AuthResponse> {
    const response = await fetch(`${API_BASE_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password, currency, initialPockets, trackingMode })
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Erreur lors de la création de compte');
    }

    this.token = data.token;
    await StorageService.setAuthToken(data.token);
    await StorageService.setCurrentUser({ ...data.user, trackingMode });
    await StorageService.setTrackingMode(trackingMode);

    return data;
  }

  /**
   * Met à jour le mode de suivi des dépenses (POCKETS ou FREE) côté serveur
   */
  public static async updateTrackingMode(trackingMode: 'POCKETS' | 'FREE'): Promise<boolean> {
    const token = await this.getAuthToken();
    if (!token) return false;

    try {
      const response = await fetch(`${API_BASE_URL}/auth/tracking-mode`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ trackingMode })
      });
      return response.ok;
    } catch (err) {
      return false;
    }
  }

  /**
   * Déconnexion
   */
  public static async logout(): Promise<void> {
    this.token = null;
    await StorageService.clearSession();
  }

  /**
   * Synchronise la file d'attente hors-ligne avec la table PostgreSQL expenses
   */
  public static async syncPendingExpenses(): Promise<{ synced: number; error?: string }> {
    try {
      const pendingQueue = await StorageService.getPendingSyncQueue();

      if (pendingQueue.length === 0) {
        return { synced: 0 };
      }

      const token = await this.getAuthToken();
      if (!token) {
        return { synced: 0, error: 'Non authentifié' };
      }

      const response = await fetch(`${API_BASE_URL}/expenses/batch-sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          expenses: pendingQueue.map(item => ({
            clientSyncId: item.clientSyncId,
            pocketId: item.pocketKey,
            amount: item.amount,
            date: item.date,
            label: item.label
          }))
        })
      });

      if (response.ok) {
        const result = await response.json();
        await StorageService.clearPendingSyncQueue();
        return { synced: result.insertedCount || pendingQueue.length };
      } else {
        const err = await response.json();
        return { synced: 0, error: err.error || 'Erreur lors de la synchronisation' };
      }
    } catch (err: any) {
      return { synced: 0, error: err.message || 'Serveur inaccessible' };
    }
  }

  /**
   * Récupère la liste des poches depuis PostgreSQL
   */
  public static async fetchPockets(): Promise<{ pockets: any[] }> {
    const list = await this.fetchPocketsFromPostgres();
    return { pockets: list };
  }

  public static async fetchPocketsFromPostgres(): Promise<any[]> {
    const token = await this.getAuthToken();
    if (!token) return [];

    try {
      const response = await fetch(`${API_BASE_URL}/pockets`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (response.ok) {
        const data = await response.json();
        return data.pockets || [];
      }
    } catch (err: any) {
      console.warn('[API Pockets] Impossible de charger les poches distantes:', err.message);
    }
    return [];
  }

  public static async createPocket(pocket: any): Promise<boolean> {
    return this.savePocketToPostgres(pocket);
  }

  public static async updatePocket(id: string, updates: any): Promise<boolean> {
    return this.savePocketToPostgres({ id, ...updates });
  }

  public static async archivePocket(id: string): Promise<boolean> {
    const token = await this.getAuthToken();
    if (!token) return false;

    try {
      const response = await fetch(`${API_BASE_URL}/pockets/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.ok;
    } catch (err) {
      return false;
    }
  }

  /**
   * Met à jour ou crée les poches dans PostgreSQL
   */
  public static async savePocketToPostgres(pocket: any): Promise<boolean> {
    const token = await this.getAuthToken();
    if (!token) return false;

    try {
      const url = pocket.id ? `${API_BASE_URL}/pockets/${pocket.id}` : `${API_BASE_URL}/pockets`;
      const method = pocket.id ? 'PUT' : 'POST';

      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(pocket)
      });

      return response.ok;
    } catch (err) {
      return false;
    }
  }

  /**
   * Récupère le cycle actif (calibration budget) depuis la base distante PostgreSQL
   */
  public static async fetchCurrentCycle(): Promise<any | null> {
    const token = await this.getAuthToken();
    if (!token) return null;

    try {
      const response = await fetch(`${API_BASE_URL}/cycles/current`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (response.ok) {
        return await response.json();
      }
    } catch (err: any) {
      console.warn('[API Cycle] Impossible de charger le cycle distant:', err.message);
    }
    return null;
  }

  /**
   * Récupère les dépenses enregistrées sur la base distante PostgreSQL
   * Retourne null si le serveur est injoignable (pour distinguer erreur réseau vs 0 dépense)
   */
  public static async fetchExpensesFromPostgres(): Promise<any[] | null> {
    const token = await this.getAuthToken();
    if (!token) return null;

    try {
      const response = await fetch(`${API_BASE_URL}/expenses`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (response.ok) {
        const data = await response.json();
        return Array.isArray(data.expenses) ? data.expenses : [];
      }
    } catch (err: any) {
      console.warn('[API Expenses] Impossible de charger les dépenses distantes:', err.message);
    }
    return null;
  }

  /**
   * Envoie au serveur toutes les suppressions de dépenses en attente (tombstones)
   */
  public static async syncPendingDeletions(): Promise<number> {
    const pendingIds = await StorageService.getPendingDeletedExpenseIds();
    if (pendingIds.length === 0) return 0;

    const token = await this.getAuthToken();
    if (!token) return 0;

    let deletedOnServer = 0;
    const confirmed: string[] = [];

    for (const targetId of pendingIds) {
      try {
        const response = await fetch(`${API_BASE_URL}/expenses/${encodeURIComponent(targetId)}`, {
          method: 'DELETE',
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (response.ok) {
          confirmed.push(targetId);
          deletedOnServer++;
        }
      } catch {
        // Restera dans la file pour la prochaine synchro
      }
    }

    if (confirmed.length > 0) {
      await StorageService.removePendingDeletedExpenseIds(confirmed);
    }
    return deletedOnServer;
  }

  /**
   * Synchronisation bidirectionnelle complète avec la base distante :
   * 1. Purge sur PostgreSQL les dépenses supprimées localement
   * 2. Envoie les dépenses locales en attente
   * 3. Hydrate la calibration du cycle actif
   * 4. Hydrate les poches et les dépenses distantes
   */
  public static async hydrateFromRemote(): Promise<{
    synced: number;
    cycleLoaded: boolean;
    expensesCount: number;
    error?: string;
  }> {
    try {
      await this.syncPendingDeletions();
      const syncResult = await this.syncPendingExpenses();
      const user = await StorageService.getCurrentUser();

      const [cycleData, remoteExpenses, remotePockets] = await Promise.all([
        this.fetchCurrentCycle(),
        this.fetchExpensesFromPostgres(),
        this.fetchPocketsFromPostgres()
      ]);

      let cycleLoaded = false;
      if (cycleData && cycleData.cycle) {
        const c = cycleData.cycle;
        const startDateStr = c.startDate ? String(c.startDate).split('T')[0] : '';
        const inferredPayDay =
          c.payDayOfMonth ||
          (startDateStr ? parseInt(startDateStr.split('-')[2], 10) : 28) ||
          28;

        const existingCalib = await StorageService.getProfileCalibration();
        const strategy =
          (cycleData.weekendStrategy as 'DYNAMIC_WEIGHT' | 'WEEKEND_PACK' | 'ROLLOVER') ||
          (user?.weekendStrategy as 'DYNAMIC_WEIGHT' | 'WEEKEND_PACK' | 'ROLLOVER') ||
          existingCalib?.weekendStrategy ||
          'DYNAMIC_WEIGHT';

        const payFrequency =
          c.payFrequency ||
          existingCalib?.payFrequency ||
          'MONTHLY';

        await StorageService.saveProfileCalibration({
          netIncome: Number(c.declaredNetIncome) || 0,
          fixedChargesTotal: Number(c.totalFixedCharges) || 0,
          sanctuarySavings: Number(c.sanctuarySavings) || 0,
          payFrequency,
          payDayOfMonth: inferredPayDay,
          payDayOfWeek: c.payDayOfWeek ?? existingCalib?.payDayOfWeek ?? 5,
          payAnchorDate: c.payAnchorDate || existingCalib?.payAnchorDate || startDateStr || undefined,
          workingDaysPerMonth: c.workingDaysPerMonth || existingCalib?.workingDaysPerMonth || 26,
          enableDailyRollover: c.enableDailyRollover !== undefined
            ? Boolean(c.enableDailyRollover)
            : (existingCalib?.enableDailyRollover ?? true),
          fixedChargesProvision: c.fixedChargesProvision !== undefined
            ? Number(c.fixedChargesProvision)
            : existingCalib?.fixedChargesProvision,
          savingsProvision: c.savingsProvision !== undefined
            ? Number(c.savingsProvision)
            : existingCalib?.savingsProvision,
          weekendStrategy: strategy,
          dailyRav: Number(cycleData.dailyRav) || 0,
          monthlyRav: Number(c.initialRavM) || 0,
          updatedAt: new Date().toISOString()
        });
        cycleLoaded = true;

        if (Array.isArray(cycleData.dailyIncomes) && cycleData.dailyIncomes.length > 0) {
          await StorageService.mergeRemoteDailyIncomes(cycleData.dailyIncomes);
        }

        if (cycleData.trackingMode === 'FREE' || cycleData.trackingMode === 'POCKETS') {
          await StorageService.setTrackingMode(cycleData.trackingMode);
        }
      }

      if (remotePockets.length > 0) {
        await StorageService.saveLocalPockets(remotePockets);
      }

      if (remoteExpenses !== null) {
        const normalized = remoteExpenses.map((e: any) => ({
          id: e.id,
          userId: user?.id || '',
          pocketKey: e.pocketId || (e.pocketName === 'Libre' ? 'FREE' : e.pocketName) || 'FREE',
          cycleId: e.cycleId || cycleData?.cycle?.id || '',
          amount: Number(e.amount) || 0,
          date: e.expenseDate ? String(e.expenseDate).split('T')[0] : new Date().toISOString().split('T')[0],
          label: e.label || e.pocketName || 'Dépense',
          clientSyncId: e.clientSyncId || e.id,
          createdAt: e.createdAt ? new Date(e.createdAt) : new Date()
        }));
        await StorageService.mergeRemoteExpenses(normalized);
      }

      return {
        synced: syncResult.synced,
        cycleLoaded,
        expensesCount: remoteExpenses ? remoteExpenses.length : 0,
        error: syncResult.error
      };
    } catch (err: any) {
      return {
        synced: 0,
        cycleLoaded: false,
        expensesCount: 0,
        error: err.message || 'Serveur inaccessible'
      };
    }
  }

  /**
   * Calibre le cycle de Reste À Vivre (revenus, charges fixes, épargne, fréquence de paie)
   */
  public static async calibrateCycle(params: {
    declaredNetIncome: number;
    totalFixedCharges: number;
    sanctuarySavings: number;
    payFrequency?: 'DAILY' | 'WEEKLY' | 'BIWEEKLY' | 'SEMI_MONTHLY' | 'MONTHLY';
    payDayOfMonth?: number;
    payDayOfWeek?: number;
    payAnchorDate?: string;
    workingDaysPerMonth?: number;
    enableDailyRollover?: boolean;
    weekendStrategy?: string;
  }): Promise<{ success: boolean; data?: any; error?: string }> {
    const token = await this.getAuthToken();
    if (!token) return { success: false, error: 'Non authentifié' };

    try {
      const response = await fetch(`${API_BASE_URL}/cycles/calibrate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(params)
      });

      const data = await response.json();
      if (!response.ok) {
        return { success: false, error: data.error || 'Erreur lors de la calibration' };
      }
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message || 'Serveur injoignable' };
    }
  }

  /**
   * Ajoute un encaissement / gain journalier (plusieurs tâches possibles le même jour)
   */
  public static async saveDailyIncome(params: {
    amount: number;
    incomeDate?: string;
    note?: string;
    clientSyncId?: string;
  }): Promise<{ success: boolean; error?: string }> {
    const token = await this.getAuthToken();
    if (!token) return { success: false, error: 'Non authentifié' };

    try {
      const response = await fetch(`${API_BASE_URL}/cycles/daily-income`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(params)
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        return { success: false, error: data.error || 'Erreur sauvegarde encaissement' };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || 'Serveur injoignable' };
    }
  }

  /**
   * Supprime un encaissement journalier côté serveur
   */
  public static async deleteDailyIncome(id: string): Promise<boolean> {
    const token = await this.getAuthToken();
    if (!token) return false;

    try {
      const response = await fetch(`${API_BASE_URL}/cycles/daily-income/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.ok;
    } catch (err) {
      return false;
    }
  }

  /**
   * Modifie une dépense existante dans PostgreSQL (matching id serveur ou clientSyncId)
   */
  public static async updateExpense(
    id: string,
    updates: { amount?: number; pocketId?: string; label?: string; expenseDate?: string; clientSyncId?: string }
  ): Promise<boolean> {
    const token = await this.getAuthToken();
    if (!token) return false;

    try {
      const response = await fetch(`${API_BASE_URL}/expenses/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(updates)
      });
      return response.ok;
    } catch (err) {
      return false;
    }
  }

  /**
   * Supprime une dépense dans PostgreSQL (par id serveur et/ou clientSyncId)
   * et nettoie les tombstones locaux dès confirmation serveur.
   */
  public static async deleteExpense(id: string, clientSyncId?: string): Promise<boolean> {
    const token = await this.getAuthToken();
    if (!token) return false;

    try {
      const qs = clientSyncId && clientSyncId !== id
        ? `?clientSyncId=${encodeURIComponent(clientSyncId)}`
        : '';
      const response = await fetch(`${API_BASE_URL}/expenses/${encodeURIComponent(id)}${qs}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });

      // Compatibilité ascendante si l'id local diffère du clientSyncId stocké sur le serveur
      let syncOk = true;
      if (clientSyncId && clientSyncId !== id) {
        const resSync = await fetch(`${API_BASE_URL}/expenses/${encodeURIComponent(clientSyncId)}`, {
          method: 'DELETE',
          headers: { 'Authorization': `Bearer ${token}` }
        }).catch(() => null);
        syncOk = Boolean(resSync && resSync.ok);
      }

      if (response.ok && syncOk) {
        const toClear = [id];
        if (clientSyncId) toClear.push(clientSyncId);
        await StorageService.removePendingDeletedExpenseIds(toClear);
        return true;
      }
      return false;
    } catch (err) {
      return false;
    }
  }
}
