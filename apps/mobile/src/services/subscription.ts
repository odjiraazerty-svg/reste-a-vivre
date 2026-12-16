import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL, ApiService } from './api';
import { StorageService } from './storage';

export type PassCategory = 'SOLO' | 'FAMILLE' | 'COMMUNAUTE' | 'ENTREPRISE';

export type PassPlanCode =
  | 'PASS_1M'
  | 'PASS_3M'
  | 'PASS_1Y'
  | 'FAM_1M'
  | 'FAM_3M'
  | 'FAM_1Y'
  | 'COM_1M'
  | 'COM_3M'
  | 'COM_1Y'
  | 'ENT_1M'
  | 'ENT_3M'
  | 'ENT_1Y';

export type SubscriptionTier = 'FREE' | 'PRO';

export interface PassPlanOption {
  code: PassPlanCode;
  category: PassCategory;
  name: string;
  durationDays: number;
  maxMembers: number;
  membersLabel: string;
  badge?: string;
  subtitle: string;
  prices: {
    FCFA: number;
    EUR: number;
    USD: number;
    CHF: number;
  };
  savingsLabel?: string;
}

export interface GroupMemberItem {
  id: string;
  userId: string;
  displayName: string;
  role: 'OWNER' | 'MEMBER';
  joinedAt: string;
}

export interface SubscriptionGroupInfo {
  id: string;
  category: PassCategory;
  name: string;
  inviteCode: string;
  maxMembers: number;
  planCode: PassPlanCode;
  expiresAt: string;
  role: 'OWNER' | 'MEMBER';
  memberCount: number;
  members: GroupMemberItem[];
}

export interface SubscriptionState {
  tier: SubscriptionTier;
  isPro: boolean;
  category: PassCategory;
  planCode: 'FREE' | PassPlanCode;
  lastPlanCode: PassPlanCode;
  expiresAt: string | null;
  daysRemaining: number;
  isExpiringSoon: boolean; // true lorsque J-3 avant expiration (0..3 jours restants)
  isExpired: boolean;
  group: SubscriptionGroupInfo | null;
  paymentGatewayEnabled: boolean;
  paymentMode?: 'sandbox' | 'live';
}

export interface PaymentGatewayConfig {
  enabled: boolean;
  provider: 'SASPAY' | 'PREVIEW';
  mode: 'sandbox' | 'live';
  defaultCountry: string;
}

export interface SasPayCheckoutResult {
  success: boolean;
  sessionId?: string;
  transactionRef?: string;
  checkoutUrl?: string;
  mode?: 'sandbox' | 'live';
  error?: string;
}

const SUBSCRIPTION_STORAGE_KEY = '@rav_subscription_state';

export const PASS_CATEGORIES: {
  code: PassCategory;
  icon: string;
  label: string;
  shortCap: string;
  headline: string;
  description: string;
}[] = [
  {
    code: 'SOLO',
    icon: '👤',
    label: 'Solo',
    shortCap: '1 pers.',
    headline: 'Pass Solo — 1 personne',
    description: 'Idéal pour piloter votre portefeuille personnel avec toutes les fonctions Budgéo Pro.'
  },
  {
    code: 'FAMILLE',
    icon: '👨‍👩‍👧‍👦',
    label: 'Famille',
    shortCap: '10 pers.',
    headline: 'Pass Famille — Jusqu’à 10 personnes',
    description: 'Un seul Pass partagé via code privé pour jusqu’à 10 proches. Chacun conserve son propre budget 100 % confidentiel.'
  },
  {
    code: 'COMMUNAUTE',
    icon: '🏘️',
    label: 'Communauté',
    shortCap: '11–30 pers.',
    headline: 'Pass Communauté — 11 à 30 personnes max',
    description: 'Conçu pour les associations, tontines, coopératives et petits groupes de 11 à 30 membres (code COM-XXXXXX). Chaque membre garde son budget 100 % privé.'
  },
  {
    code: 'ENTREPRISE',
    icon: '🏢',
    label: 'Entreprise',
    shortCap: '31–100 emp.',
    headline: 'Pass Entreprise — 31 à 100 employés',
    description: 'Offrez Budgéo Pro comme avantage social à vos équipes (31 à 100 collaborateurs, ~200 FCFA/employé/mois, code ENT-XXXXXX). Chaque salarié gère son budget en toute confidentialité.'
  }
];

export const PASS_PLANS: PassPlanOption[] = [
  // ── SOLO (1 personne) — Base 500 FCFA / mois ──
  {
    code: 'PASS_1M',
    category: 'SOLO',
    name: 'Pass Solo 1 mois',
    durationDays: 30,
    maxMembers: 1,
    membersLabel: '1 personne',
    subtitle: '30 jours d’accès Pro • Sans reconduction forcée',
    prices: { FCFA: 500, EUR: 0.99, USD: 1.19, CHF: 0.99 }
  },
  {
    code: 'PASS_3M',
    category: 'SOLO',
    name: 'Pass Solo 3 mois',
    durationDays: 90,
    maxMembers: 1,
    membersLabel: '1 personne',
    badge: 'POPULAIRE • -17 %',
    subtitle: '90 jours • ~417 FCFA / mois (tarif dégressif)',
    prices: { FCFA: 1250, EUR: 2.49, USD: 2.79, CHF: 2.49 },
    savingsLabel: 'Économisez 250 FCFA'
  },
  {
    code: 'PASS_1Y',
    category: 'SOLO',
    name: 'Pass Solo 1 an',
    durationDays: 365,
    maxMembers: 1,
    membersLabel: '1 personne',
    badge: '2 MOIS OFFERTS',
    subtitle: '365 jours • 10 mois payés = 12 mois d’accès',
    prices: { FCFA: 5000, EUR: 9.99, USD: 10.99, CHF: 9.99 },
    savingsLabel: 'Économisez 1 000 FCFA'
  },

  // ── FAMILLE (jusqu'à 10 personnes) — Base 2 000 FCFA / mois (200 FCFA/pers.) ──
  {
    code: 'FAM_1M',
    category: 'FAMILLE',
    name: 'Pass Famille 1 mois',
    durationDays: 30,
    maxMembers: 10,
    membersLabel: 'Jusqu’à 10 personnes',
    subtitle: '30 jours • 10 comptes indépendants (200 FCFA/pers.)',
    prices: { FCFA: 2000, EUR: 3.99, USD: 4.49, CHF: 3.99 }
  },
  {
    code: 'FAM_3M',
    category: 'FAMILLE',
    name: 'Pass Famille 3 mois',
    durationDays: 90,
    maxMembers: 10,
    membersLabel: 'Jusqu’à 10 personnes',
    badge: 'POPULAIRE • -17 %',
    subtitle: '90 jours • Code Famille privé pour jusqu’à 10 membres',
    prices: { FCFA: 5000, EUR: 9.99, USD: 10.99, CHF: 9.99 },
    savingsLabel: 'Économisez 1 000 FCFA'
  },
  {
    code: 'FAM_1Y',
    category: 'FAMILLE',
    name: 'Pass Famille 1 an',
    durationDays: 365,
    maxMembers: 10,
    membersLabel: 'Jusqu’à 10 personnes',
    badge: '2 MOIS OFFERTS',
    subtitle: '365 jours • Toute la famille couverte 12 mois',
    prices: { FCFA: 20000, EUR: 34.9, USD: 38.9, CHF: 34.9 },
    savingsLabel: 'Économisez 4 000 FCFA'
  },

  // ── COMMUNAUTÉ (11 à 30 personnes max) — Base 5 000 FCFA / mois ──
  {
    code: 'COM_1M',
    category: 'COMMUNAUTE',
    name: 'Pass Communauté 1 mois',
    durationDays: 30,
    maxMembers: 30,
    membersLabel: '11 à 30 personnes',
    subtitle: '30 jours • Associations, tontines & coopératives (30 membres max)',
    prices: { FCFA: 5000, EUR: 9.99, USD: 10.99, CHF: 9.99 }
  },
  {
    code: 'COM_3M',
    category: 'COMMUNAUTE',
    name: 'Pass Communauté 3 mois',
    durationDays: 90,
    maxMembers: 30,
    membersLabel: '11 à 30 personnes',
    badge: 'POPULAIRE • -17 %',
    subtitle: '90 jours • Code communautaire privé (jusqu’à 30 membres)',
    prices: { FCFA: 12500, EUR: 24.9, USD: 27.9, CHF: 24.9 },
    savingsLabel: 'Économisez 2 500 FCFA'
  },
  {
    code: 'COM_1Y',
    category: 'COMMUNAUTE',
    name: 'Pass Communauté 1 an',
    durationDays: 365,
    maxMembers: 30,
    membersLabel: '11 à 30 personnes',
    badge: '2 MOIS OFFERTS',
    subtitle: '365 jours • 10 mois payés = 12 mois (jusqu’à 30 membres)',
    prices: { FCFA: 50000, EUR: 84.9, USD: 94.9, CHF: 84.9 },
    savingsLabel: 'Économisez 10 000 FCFA'
  },

  // ── ENTREPRISE (31 à 100 employés) — Base 20 000 FCFA / mois ──
  {
    code: 'ENT_1M',
    category: 'ENTREPRISE',
    name: 'Pass Entreprise 1 mois',
    durationDays: 30,
    maxMembers: 100,
    membersLabel: '31 à 100 employés',
    subtitle: '30 jours • Jusqu’à 100 collaborateurs (~200 FCFA/employé)',
    prices: { FCFA: 20000, EUR: 34.9, USD: 38.9, CHF: 34.9 }
  },
  {
    code: 'ENT_3M',
    category: 'ENTREPRISE',
    name: 'Pass Entreprise 3 mois',
    durationDays: 90,
    maxMembers: 100,
    membersLabel: '31 à 100 employés',
    badge: 'POPULAIRE • -17 %',
    subtitle: '90 jours • Code Entreprise dédié & gestion des collaborateurs',
    prices: { FCFA: 50000, EUR: 84.9, USD: 94.9, CHF: 84.9 },
    savingsLabel: 'Économisez 10 000 FCFA'
  },
  {
    code: 'ENT_1Y',
    category: 'ENTREPRISE',
    name: 'Pass Entreprise 1 an',
    durationDays: 365,
    maxMembers: 100,
    membersLabel: '31 à 100 employés',
    badge: '2 MOIS OFFERTS',
    subtitle: '365 jours • 10 mois payés = 12 mois (jusqu’à 100 employés)',
    prices: { FCFA: 200000, EUR: 349.0, USD: 389.0, CHF: 349.0 },
    savingsLabel: 'Économisez 40 000 FCFA'
  }
];

export const FREE_FEATURES = [
  'Suivi quotidien de votre budget',
  '1 mode de suivi (Poches guidées ou Saisie libre)',
  'Saisie rapide des dépenses',
  'Jauge du disponible du jour'
];

export const PRO_FEATURES = [
  'Tableau de bord avancé & courbes 7 jours',
  'Audit IA & chasse aux charges',
  'Synchronisation cloud multi-appareils',
  'Exports PDF et Word de vos bilans'
];

export function resolvePlanCategory(planCode?: string | null): PassCategory {
  if (!planCode) return 'SOLO';
  if (planCode.startsWith('FAM_')) return 'FAMILLE';
  if (planCode.startsWith('COM_')) return 'COMMUNAUTE';
  if (planCode.startsWith('ENT_')) return 'ENTREPRISE';
  return 'SOLO';
}

export function isValidPlanCode(code?: string | null): code is PassPlanCode {
  return PASS_PLANS.some(p => p.code === code);
}

export function formatPlanPrice(plan: PassPlanOption, currency: string): string {
  const key = (['FCFA', 'EUR', 'USD', 'CHF'].includes(currency) ? currency : 'FCFA') as keyof PassPlanOption['prices'];
  const val = plan.prices[key] ?? plan.prices.FCFA;
  if (key === 'FCFA') {
    return `${Math.round(val).toLocaleString('fr-FR')} FCFA`;
  }
  const sym = key === 'EUR' ? '€' : key === 'USD' ? '$' : 'CHF';
  return `${val.toFixed(2)} ${sym}`;
}

function generateLocalInviteCode(category: PassCategory): string {
  const prefix = category === 'ENTREPRISE' ? 'ENT' : category === 'COMMUNAUTE' ? 'COM' : 'FAM';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let body = '';
  for (let i = 0; i < 6; i++) {
    body += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${body}`;
}

export function computeLocalSubscriptionState(raw: {
  tier?: string | null;
  planCode?: string | null;
  lastPlanCode?: string | null;
  expiresAt?: string | null;
  group?: SubscriptionGroupInfo | null;
}): SubscriptionState {
  const now = Date.now();
  const expiryMs = raw.expiresAt ? new Date(raw.expiresAt).getTime() : NaN;
  const hasValidExpiry = !isNaN(expiryMs);
  const msRemaining = hasValidExpiry ? expiryMs - now : -1;
  const isPro = Boolean(raw.tier === 'PRO' && hasValidExpiry && msRemaining > 0);
  const daysRemaining = isPro ? Math.max(0, Math.ceil(msRemaining / (1000 * 60 * 60 * 24))) : 0;
  const isExpiringSoon = isPro && daysRemaining <= 3;

  const validPlan: PassPlanCode = isValidPlanCode(raw.planCode)
    ? raw.planCode
    : isValidPlanCode(raw.lastPlanCode)
      ? raw.lastPlanCode
      : 'PASS_3M';

  const lastPlanCode: PassPlanCode = isValidPlanCode(raw.lastPlanCode)
    ? raw.lastPlanCode
    : validPlan;

  const isExpired = Boolean(
    !isPro &&
    hasValidExpiry &&
    msRemaining <= 0 &&
    raw.planCode &&
    raw.planCode !== 'FREE'
  );

  const effectivePlanCode: 'FREE' | PassPlanCode = isPro ? validPlan : 'FREE';
  const category = raw.group?.category || resolvePlanCategory(isPro ? effectivePlanCode : lastPlanCode);

  return {
    tier: isPro ? 'PRO' : 'FREE',
    isPro,
    category,
    planCode: effectivePlanCode,
    lastPlanCode,
    expiresAt: hasValidExpiry ? new Date(expiryMs).toISOString() : null,
    daysRemaining,
    isExpiringSoon,
    isExpired,
    group: raw.group || null,
    paymentGatewayEnabled: false
  };
}

type Listener = (state: SubscriptionState) => void;

export class SubscriptionService {
  private static listeners = new Set<Listener>();

  public static subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private static notify(state: SubscriptionState) {
    this.listeners.forEach(fn => {
      try {
        fn(state);
      } catch {}
    });
  }

  public static async getLocalState(): Promise<SubscriptionState> {
    try {
      const raw = await AsyncStorage.getItem(SUBSCRIPTION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return computeLocalSubscriptionState(parsed);
      }
      const user = await StorageService.getCurrentUser();
      return computeLocalSubscriptionState({
        tier: user?.subscriptionTier,
        planCode: (user as any)?.subscriptionPlan,
        expiresAt: (user as any)?.subscriptionExpiresAt
      });
    } catch {
      return computeLocalSubscriptionState({});
    }
  }

  public static async saveLocalState(state: SubscriptionState): Promise<void> {
    await AsyncStorage.setItem(SUBSCRIPTION_STORAGE_KEY, JSON.stringify(state));
    const user = await StorageService.getCurrentUser();
    if (user) {
      await StorageService.setCurrentUser({
        ...user,
        subscriptionTier: state.tier
      });
    }
    this.notify(state);
  }

  public static async clearLocalState(): Promise<void> {
    await AsyncStorage.removeItem(SUBSCRIPTION_STORAGE_KEY);
    this.notify(computeLocalSubscriptionState({}));
  }

  public static async fetchPaymentConfig(): Promise<PaymentGatewayConfig> {
    try {
      const res = await fetch(`${API_BASE_URL}/payments/config`);
      if (res.ok) {
        const data = await res.json();
        return {
          enabled: Boolean(data.enabled),
          provider: data.enabled ? 'SASPAY' : 'PREVIEW',
          mode: data.mode === 'live' ? 'live' : 'sandbox',
          defaultCountry: data.defaultCountry || 'CI'
        };
      }
    } catch {}
    return { enabled: false, provider: 'PREVIEW', mode: 'sandbox', defaultCountry: 'CI' };
  }

  /**
   * Initie une session de paiement hébergée SasPay (Wave, Orange Money, MTN, Moov, Carte)
   */
  public static async startSasPayCheckout(params: {
    planCode: PassPlanCode;
    currency?: string;
    country?: string;
    groupName?: string;
  }): Promise<SasPayCheckoutResult> {
    const token = await ApiService.getAuthToken();
    if (!token) {
      return { success: false, error: 'Session expirée. Veuillez vous reconnecter.' };
    }

    try {
      const res = await fetch(`${API_BASE_URL}/payments/saspay/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(params)
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error: data.error || 'Impossible de créer la session de paiement SasPay.'
        };
      }

      return {
        success: true,
        sessionId: data.sessionId,
        transactionRef: data.transactionRef,
        checkoutUrl: data.checkoutUrl,
        mode: data.mode === 'live' ? 'live' : 'sandbox'
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Serveur de paiement momentanément injoignable.'
      };
    }
  }

  /**
   * Vérifie en temps réel si le paiement SasPay a été confirmé et active Budgéo Pro localement
   */
  public static async checkSasPayPaymentStatus(
    sessionIdOrRef: string
  ): Promise<{ status: string; paid: boolean; state?: SubscriptionState }> {
    const token = await ApiService.getAuthToken();
    if (!token || !sessionIdOrRef) {
      return { status: 'UNKNOWN', paid: false };
    }

    try {
      const res = await fetch(`${API_BASE_URL}/payments/status/${encodeURIComponent(sessionIdOrRef)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) return { status: 'PENDING', paid: false };
      const data = await res.json();

      if (data.paid && data.subscription) {
        const next = computeLocalSubscriptionState({
          tier: data.subscription.tier,
          planCode: data.subscription.planCode,
          lastPlanCode: data.subscription.lastPlanCode,
          expiresAt: data.subscription.expiresAt,
          group: data.subscription.group || null
        });
        await this.saveLocalState(next);
        return { status: 'ACTIVE', paid: true, state: next };
      }

      return { status: data.status || 'PENDING', paid: false };
    } catch {
      return { status: 'PENDING', paid: false };
    }
  }

  public static async syncFromRemote(): Promise<SubscriptionState> {
    const local = await this.getLocalState();
    const token = await ApiService.getAuthToken();
    if (!token) return local;

    try {
      const res = await fetch(`${API_BASE_URL}/subscriptions/status`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) return local;
      const data = await res.json();
      const computed = computeLocalSubscriptionState({
        tier: data.tier,
        planCode: data.planCode,
        lastPlanCode: data.lastPlanCode,
        expiresAt: data.expiresAt,
        group: data.group || null
      });
      await this.saveLocalState(computed);
      return computed;
    } catch {
      return local;
    }
  }

  /**
   * Active ou renouvelle un Pass Solo, Famille (10 pers.) ou Communauté (10+ pers.).
   * Cumule automatiquement les jours restants et génère un code d'invitation pour les Pass de groupe.
   */
  public static async activatePass(
    planCode: PassPlanCode,
    currency: string = 'FCFA',
    groupName?: string
  ): Promise<{ state: SubscriptionState; message: string }> {
    const plan = PASS_PLANS.find(p => p.code === planCode) || PASS_PLANS[0];
    const current = await this.getLocalState();
    const user = await StorageService.getCurrentUser();
    const now = Date.now();
    const existingExpiry = current.expiresAt ? new Date(current.expiresAt).getTime() : 0;
    const baseMs = existingExpiry > now ? existingExpiry : now;
    const nextExpiry = new Date(baseMs + plan.durationDays * 24 * 60 * 60 * 1000);

    let localGroup: SubscriptionGroupInfo | null = null;
    if (plan.category === 'FAMILLE' || plan.category === 'COMMUNAUTE' || plan.category === 'ENTREPRISE') {
      const ownerName = user?.username ? `@${user.username}` : (user?.email?.split('@')[0] || 'Gestionnaire');
      const existingCode = current.group?.category === plan.category
        ? current.group.inviteCode
        : generateLocalInviteCode(plan.category);
      const defaultName = plan.category === 'FAMILLE'
        ? `Famille ${ownerName.replace(/^@/, '')}`
        : plan.category === 'ENTREPRISE'
          ? `Entreprise ${ownerName.replace(/^@/, '')}`
          : `Communauté ${ownerName.replace(/^@/, '')}`;

      localGroup = {
        id: current.group?.id || `local-group-${Date.now()}`,
        category: plan.category,
        name: groupName?.trim() || current.group?.name || defaultName,
        inviteCode: existingCode,
        maxMembers: plan.maxMembers,
        planCode: plan.code,
        expiresAt: nextExpiry.toISOString(),
        role: 'OWNER',
        memberCount: current.group?.members?.length || 1,
        members: current.group?.members?.length
          ? current.group.members
          : [
              {
                id: 'owner-local',
                userId: user?.id || 'local-user',
                displayName: ownerName,
                role: 'OWNER',
                joinedAt: new Date().toISOString()
              }
            ]
      };
    }

    let finalState = computeLocalSubscriptionState({
      tier: 'PRO',
      planCode: plan.code,
      lastPlanCode: plan.code,
      expiresAt: nextExpiry.toISOString(),
      group: localGroup
    });

    const token = await ApiService.getAuthToken();
    if (token) {
      try {
        const res = await fetch(`${API_BASE_URL}/subscriptions/activate-pass`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ planCode: plan.code, currency, groupName })
        });
        if (res.ok) {
          const data = await res.json();
          finalState = computeLocalSubscriptionState({
            tier: data.tier,
            planCode: data.planCode,
            lastPlanCode: data.lastPlanCode || plan.code,
            expiresAt: data.expiresAt,
            group: data.group || localGroup
          });
        }
      } catch {}
    }

    await this.saveLocalState(finalState);
    const dateLabel = finalState.expiresAt
      ? new Date(finalState.expiresAt).toLocaleDateString('fr-FR')
      : '';
    return {
      state: finalState,
      message: `${plan.name} activé jusqu’au ${dateLabel} (sans reconduction forcée).`
    };
  }

  /**
   * Rejoindre un groupe Famille (max 10 pers.) ou Communauté (10+ pers.) via un code d'invitation.
   */
  public static async joinGroupByCode(
    inviteCode: string
  ): Promise<{ success: boolean; state?: SubscriptionState; message: string }> {
    const clean = inviteCode.trim().toUpperCase();
    if (!clean || clean.length < 5) {
      return { success: false, message: 'Veuillez saisir un code valide (ex: FAM-XXXXXX, COM-XXXXXX ou ENT-XXXXXX).' };
    }

    const token = await ApiService.getAuthToken();
    if (token) {
      try {
        const res = await fetch(`${API_BASE_URL}/subscriptions/join-group`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ inviteCode: clean })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          const next = computeLocalSubscriptionState({
            tier: data.tier,
            planCode: data.planCode,
            lastPlanCode: data.lastPlanCode,
            expiresAt: data.expiresAt,
            group: data.group || null
          });
          await this.saveLocalState(next);
          return { success: true, state: next, message: data.message || 'Accès Budgéo Pro activé via le groupe !' };
        }
        if (res.status !== 404) {
          return { success: false, message: data.error || 'Impossible de rejoindre ce groupe.' };
        }
      } catch {}
    }

    // Fallback mode aperçu local si le backend n'est pas encore redéployé et le code suit le format FAM- / COM- / ENT-
    if (clean.startsWith('FAM-') || clean.startsWith('COM-') || clean.startsWith('ENT-')) {
      const category: PassCategory = clean.startsWith('ENT-')
        ? 'ENTREPRISE'
        : clean.startsWith('COM-')
          ? 'COMMUNAUTE'
          : 'FAMILLE';
      const planCode: PassPlanCode = category === 'ENTREPRISE'
        ? 'ENT_1M'
        : category === 'COMMUNAUTE'
          ? 'COM_1M'
          : 'FAM_1M';
      const maxMembers = category === 'ENTREPRISE' ? 100 : category === 'COMMUNAUTE' ? 30 : 10;
      const defaultGroupName = category === 'ENTREPRISE'
        ? 'Entreprise Budgéo'
        : category === 'COMMUNAUTE'
          ? 'Communauté Budgéo'
          : 'Groupe Famille Budgéo';
      const categoryDisplay = category === 'ENTREPRISE'
        ? 'Entreprise'
        : category === 'COMMUNAUTE'
          ? 'Communauté'
          : 'Famille';
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const user = await StorageService.getCurrentUser();
      const meName = user?.username ? `@${user.username}` : 'Vous';
      const group: SubscriptionGroupInfo = {
        id: `joined-${clean}`,
        category,
        name: defaultGroupName,
        inviteCode: clean,
        maxMembers,
        planCode,
        expiresAt,
        role: 'MEMBER',
        memberCount: 2,
        members: [
          { id: 'm-owner', userId: 'owner', displayName: 'Gestionnaire', role: 'OWNER', joinedAt: new Date().toISOString() },
          { id: 'm-self', userId: user?.id || 'me', displayName: meName, role: 'MEMBER', joinedAt: new Date().toISOString() }
        ]
      };
      const next = computeLocalSubscriptionState({
        tier: 'PRO',
        planCode,
        lastPlanCode: planCode,
        expiresAt,
        group
      });
      await this.saveLocalState(next);
      return { success: true, state: next, message: `Code ${clean} reconnu ! Votre accès Budgéo Pro (${categoryDisplay}) est actif.` };
    }

    return { success: false, message: 'Code introuvable. Utilisez un code au format FAM-XXXXXX, COM-XXXXXX ou ENT-XXXXXX.' };
  }

  public static async removeGroupMember(memberId: string): Promise<SubscriptionState> {
    const current = await this.getLocalState();
    let updatedGroup = current.group;

    if (updatedGroup) {
      const filtered = updatedGroup.members.filter(m => m.id !== memberId || m.role === 'OWNER');
      updatedGroup = {
        ...updatedGroup,
        members: filtered,
        memberCount: filtered.length
      };
    }

    const token = await ApiService.getAuthToken();
    if (token) {
      try {
        const res = await fetch(`${API_BASE_URL}/subscriptions/group/members/${encodeURIComponent(memberId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          if (data.group) updatedGroup = data.group;
        }
      } catch {}
    }

    const next = { ...current, group: updatedGroup };
    await this.saveLocalState(next);
    return next;
  }

  public static async simulateState(
    mode: 'FREE' | 'EXPIRING_SOON' | 'EXPIRED'
  ): Promise<SubscriptionState> {
    const current = await this.getLocalState();
    const now = Date.now();
    let localNext: SubscriptionState;

    if (mode === 'FREE') {
      localNext = computeLocalSubscriptionState({
        tier: 'FREE',
        planCode: 'FREE',
        lastPlanCode: 'PASS_3M',
        expiresAt: null,
        group: null
      });
    } else if (mode === 'EXPIRING_SOON') {
      const in2Days = new Date(now + 2 * 24 * 60 * 60 * 1000).toISOString();
      const activePlan = current.planCode !== 'FREE' ? current.planCode : current.lastPlanCode;
      localNext = computeLocalSubscriptionState({
        tier: 'PRO',
        planCode: activePlan,
        lastPlanCode: activePlan,
        expiresAt: in2Days,
        group: current.group ? { ...current.group, expiresAt: in2Days } : null
      });
    } else {
      const yesterday = new Date(now - 24 * 60 * 60 * 1000).toISOString();
      const activePlan = current.planCode !== 'FREE' ? current.planCode : current.lastPlanCode;
      localNext = computeLocalSubscriptionState({
        tier: 'FREE',
        planCode: activePlan,
        lastPlanCode: activePlan,
        expiresAt: yesterday,
        group: current.group ? { ...current.group, expiresAt: yesterday } : null
      });
    }

    const token = await ApiService.getAuthToken();
    if (token) {
      try {
        const res = await fetch(`${API_BASE_URL}/subscriptions/simulate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ mode })
        });
        if (res.ok) {
          const data = await res.json();
          localNext = computeLocalSubscriptionState({
            tier: data.tier,
            planCode: data.planCode,
            lastPlanCode: data.lastPlanCode,
            expiresAt: data.expiresAt,
            group: data.group || null
          });
        }
      } catch {}
    }

    await this.saveLocalState(localNext);
    return localNext;
  }
}
