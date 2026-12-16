import { FastifyPluginAsync } from 'fastify';
import { query } from '../db/pool';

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

export interface PassPlanDefinition {
  code: PassPlanCode;
  category: PassCategory;
  name: string;
  durationDays: number;
  maxMembers: number; // 1 = Solo, 10 = Famille, 100 = Communauté (10+ extensible)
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

export const PASS_PLANS: PassPlanDefinition[] = [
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
    subtitle: '90 jours • ~417 FCFA/mois (tarif dégressif)',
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
    subtitle: '90 jours • Jusqu’à 10 membres via code famille privé',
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
    prices: { FCFA: 20000, EUR: 39.9, USD: 43.9, CHF: 39.9 },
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
    subtitle: '30 jours • Associations, tontines, coopératives (jusqu’à 30 membres)',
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
    subtitle: '90 jours • Code communautaire dédié (jusqu’à 30 membres)',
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
    prices: { FCFA: 50000, EUR: 99.9, USD: 109.9, CHF: 99.9 },
    savingsLabel: 'Économisez 10 000 FCFA'
  },

  // ── ENTREPRISE (31 à 100 employés, +100 sur devis) — Base 20 000 FCFA / mois ──
  {
    code: 'ENT_1M',
    category: 'ENTREPRISE',
    name: 'Pass Entreprise 1 mois',
    durationDays: 30,
    maxMembers: 100,
    membersLabel: '31 à 100 employés',
    subtitle: '30 jours • Avantage salarié, 100 % confidentiel (+100 sur devis)',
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
    subtitle: '90 jours • Code Entreprise privé (ENT-) & gestion des licences',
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
    subtitle: '365 jours • 10 mois payés = 12 mois pour vos collaborateurs',
    prices: { FCFA: 200000, EUR: 349.0, USD: 389.0, CHF: 349.0 },
    savingsLabel: 'Économisez 40 000 FCFA'
  }
];

export function resolvePlanCategory(planCode?: string | null): PassCategory {
  if (!planCode) return 'SOLO';
  if (planCode.startsWith('FAM_')) return 'FAMILLE';
  if (planCode.startsWith('COM_')) return 'COMMUNAUTE';
  if (planCode.startsWith('ENT_')) return 'ENTREPRISE';
  return 'SOLO';
}

function generateInviteCode(category: PassCategory): string {
  const prefix = category === 'ENTREPRISE' ? 'ENT' : category === 'COMMUNAUTE' ? 'COM' : 'FAM';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let body = '';
  for (let i = 0; i < 6; i++) {
    body += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${body}`;
}

let subscriptionSchemaEnsured = false;

export function isSasPayEnabled(): boolean {
  return Boolean(process.env.SASPAY_API_KEY && process.env.SASPAY_API_KEY.trim().length > 5);
}

export function getSasPayMode(): 'sandbox' | 'live' {
  const mode = (process.env.SASPAY_MODE || '').toLowerCase();
  if (mode === 'live') return 'live';
  if (process.env.SASPAY_API_KEY?.startsWith('sk_live_')) return 'live';
  return 'sandbox';
}

export async function ensureSubscriptionSchema() {
  if (subscriptionSchemaEnsured) return;
  try {
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_plan VARCHAR(20) DEFAULT 'FREE'`);
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_expires_at TIMESTAMPTZ`);
    await query(`
      CREATE TABLE IF NOT EXISTS subscription_passes (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        plan_code VARCHAR(20) NOT NULL,
        category VARCHAR(20) NOT NULL DEFAULT 'SOLO',
        duration_days INT NOT NULL,
        max_members INT NOT NULL DEFAULT 1,
        amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
        currency VARCHAR(10) NOT NULL DEFAULT 'FCFA',
        provider VARCHAR(30) NOT NULL DEFAULT 'MANUAL_PREVIEW',
        transaction_ref VARCHAR(120) UNIQUE,
        saspay_session_id VARCHAR(120),
        group_name_draft VARCHAR(100),
        raw_webhook_payload JSONB,
        status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
        starts_at TIMESTAMPTZ DEFAULT NOW(),
        expires_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await query(`ALTER TABLE subscription_passes ADD COLUMN IF NOT EXISTS category VARCHAR(20) DEFAULT 'SOLO'`);
    await query(`ALTER TABLE subscription_passes ADD COLUMN IF NOT EXISTS max_members INT DEFAULT 1`);
    await query(`ALTER TABLE subscription_passes ADD COLUMN IF NOT EXISTS saspay_session_id VARCHAR(120)`);
    await query(`ALTER TABLE subscription_passes ADD COLUMN IF NOT EXISTS group_name_draft VARCHAR(100)`);
    await query(`ALTER TABLE subscription_passes ADD COLUMN IF NOT EXISTS raw_webhook_payload JSONB`);
    await query(`ALTER TABLE subscription_passes ALTER COLUMN expires_at DROP NOT NULL`);
    await query(`CREATE INDEX IF NOT EXISTS idx_subscription_passes_user ON subscription_passes(user_id, created_at DESC)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_subscription_passes_saspay ON subscription_passes(saspay_session_id)`);

    await query(`
      CREATE TABLE IF NOT EXISTS subscription_groups (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        category VARCHAR(20) NOT NULL,
        name VARCHAR(100) NOT NULL,
        invite_code VARCHAR(24) UNIQUE NOT NULL,
        max_members INT NOT NULL DEFAULT 10,
        plan_code VARCHAR(20) NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await query(`CREATE INDEX IF NOT EXISTS idx_subscription_groups_owner ON subscription_groups(owner_user_id)`);

    await query(`
      CREATE TABLE IF NOT EXISTS subscription_group_members (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        group_id UUID NOT NULL REFERENCES subscription_groups(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role VARCHAR(20) NOT NULL DEFAULT 'MEMBER',
        joined_at TIMESTAMPTZ DEFAULT NOW(),
        CONSTRAINT uq_subscription_group_member UNIQUE (group_id, user_id)
      )
    `);
    await query(`CREATE INDEX IF NOT EXISTS idx_subscription_group_members_user ON subscription_group_members(user_id)`);
    subscriptionSchemaEnsured = true;
  } catch (err: any) {
    console.warn('[Subscription Schema Ensure Warning]', err.message);
  }
}

export function computeSubscriptionSnapshot(userRow: {
  subscription_tier?: string | null;
  subscription_plan?: string | null;
  subscription_expires_at?: string | Date | null;
}) {
  const now = new Date();
  const expiresAt = userRow.subscription_expires_at ? new Date(userRow.subscription_expires_at) : null;
  const hasValidExpiry = Boolean(expiresAt && !isNaN(expiresAt.getTime()));
  const msRemaining = hasValidExpiry && expiresAt ? expiresAt.getTime() - now.getTime() : -1;
  const isPro = Boolean(
    userRow.subscription_tier === 'PRO' &&
    hasValidExpiry &&
    msRemaining > 0
  );
  const daysRemaining = isPro ? Math.max(0, Math.ceil(msRemaining / (1000 * 60 * 60 * 24))) : 0;
  const isExpiringSoon = isPro && daysRemaining <= 3;
  const isExpired = Boolean(
    !isPro &&
    hasValidExpiry &&
    msRemaining <= 0 &&
    userRow.subscription_plan &&
    userRow.subscription_plan !== 'FREE'
  );

  const planCode = isPro ? (userRow.subscription_plan || 'PASS_1M') : 'FREE';
  const lastPlanCode = userRow.subscription_plan && userRow.subscription_plan !== 'FREE'
    ? userRow.subscription_plan
    : 'PASS_3M';

  return {
    tier: isPro ? 'PRO' : 'FREE',
    isPro,
    category: resolvePlanCategory(isPro ? planCode : lastPlanCode),
    planCode,
    lastPlanCode,
    expiresAt: hasValidExpiry && expiresAt ? expiresAt.toISOString() : null,
    daysRemaining,
    isExpiringSoon,
    isExpired,
    paymentGatewayEnabled: isSasPayEnabled(),
    paymentProvider: isSasPayEnabled() ? 'SASPAY' : 'PREVIEW',
    paymentMode: getSasPayMode()
  };
}

export async function fetchUserGroupInfo(userId: string) {
  const groups = await query(
    `SELECT g.id, g.owner_user_id AS "ownerUserId", g.category, g.name,
            g.invite_code AS "inviteCode", g.max_members AS "maxMembers",
            g.plan_code AS "planCode", g.expires_at AS "expiresAt",
            m.role
     FROM subscription_group_members m
     JOIN subscription_groups g ON g.id = m.group_id
     WHERE m.user_id = $1
     ORDER BY g.expires_at DESC
     LIMIT 1`,
    [userId]
  );

  if (groups.length === 0) return null;
  const g = groups[0];

  const members = await query(
    `SELECT m.id, m.user_id AS "userId", m.role, m.joined_at AS "joinedAt",
            COALESCE(u.username, u.email, 'Membre') AS "displayName"
     FROM subscription_group_members m
     JOIN users u ON u.id = m.user_id
     WHERE m.group_id = $1
     ORDER BY CASE WHEN m.role = 'OWNER' THEN 0 ELSE 1 END, m.joined_at ASC`,
    [g.id]
  );

  return {
    id: g.id,
    category: g.category as PassCategory,
    name: g.name,
    inviteCode: g.inviteCode,
    maxMembers: Number(g.maxMembers) || 10,
    planCode: g.planCode,
    expiresAt: new Date(g.expiresAt).toISOString(),
    role: g.role as 'OWNER' | 'MEMBER',
    memberCount: members.length,
    members
  };
}

/**
 * Active ou prolonge de manière idempotente un Pass Budgéo Pro (Solo, Famille ou Communauté)
 * pour un utilisateur après confirmation SasPay (ou mode aperçu).
 */
export async function applyPassActivation(params: {
  userId: string;
  planCode: PassPlanCode;
  groupName?: string | null;
}) {
  const plan = PASS_PLANS.find(p => p.code === params.planCode);
  if (!plan) {
    throw new Error(`Code Pass inconnu: ${params.planCode}`);
  }

  const userRows = await query(
    `SELECT username, email, subscription_tier, subscription_plan, subscription_expires_at, currency
     FROM users WHERE id = $1`,
    [params.userId]
  );

  if (userRows.length === 0) {
    throw new Error('Utilisateur introuvable');
  }

  const now = new Date();
  const currentExpiry = userRows[0].subscription_expires_at
    ? new Date(userRows[0].subscription_expires_at)
    : null;

  // Cumul intelligent : si renouvellement avant expiration (ex. J-3), aucun jour n'est perdu
  const baseDate = currentExpiry && currentExpiry.getTime() > now.getTime()
    ? currentExpiry
    : now;
  const newExpiry = new Date(baseDate.getTime() + plan.durationDays * 24 * 60 * 60 * 1000);

  await query(
    `UPDATE users
     SET subscription_tier = 'PRO',
         subscription_plan = $1,
         subscription_expires_at = $2,
         updated_at = NOW()
     WHERE id = $3`,
    [plan.code, newExpiry.toISOString(), params.userId]
  );

  if (plan.category === 'FAMILLE' || plan.category === 'COMMUNAUTE' || plan.category === 'ENTREPRISE') {
    const existingOwned = await query(
      `SELECT id FROM subscription_groups WHERE owner_user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [params.userId]
    );
    const ownerLabel = userRows[0].username || userRows[0].email?.split('@')[0] || 'Budgéo';
    const defaultName = plan.category === 'FAMILLE'
      ? `Famille ${ownerLabel}`
      : plan.category === 'ENTREPRISE'
        ? `Entreprise ${ownerLabel}`
        : `Communauté ${ownerLabel}`;

    let groupId: string;
    if (existingOwned.length > 0) {
      groupId = existingOwned[0].id;
      await query(
        `UPDATE subscription_groups
         SET category = $1,
             max_members = $2,
             plan_code = $3,
             expires_at = $4,
             name = COALESCE($5, name),
             updated_at = NOW()
         WHERE id = $6`,
        [plan.category, plan.maxMembers, plan.code, newExpiry.toISOString(), params.groupName?.trim() || null, groupId]
      );
    } else {
      const inviteCode = generateInviteCode(plan.category);
      const inserted = await query(
        `INSERT INTO subscription_groups (owner_user_id, category, name, invite_code, max_members, plan_code, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [params.userId, plan.category, params.groupName?.trim() || defaultName, inviteCode, plan.maxMembers, plan.code, newExpiry.toISOString()]
      );
      groupId = inserted[0].id;
    }

    await query(
      `INSERT INTO subscription_group_members (group_id, user_id, role)
       VALUES ($1, $2, 'OWNER')
       ON CONFLICT (group_id, user_id) DO NOTHING`,
      [groupId, params.userId]
    );
  }

  const group = await fetchUserGroupInfo(params.userId);
  const snapshot = computeSubscriptionSnapshot({
    subscription_tier: 'PRO',
    subscription_plan: plan.code,
    subscription_expires_at: newExpiry
  });

  return {
    plan,
    startsAt: baseDate,
    expiresAt: newExpiry,
    snapshot,
    group
  };
}

export const subscriptionRoutes: FastifyPluginAsync = async (fastify) => {
  // 1. Catalogue des Pass prépayés (Solo, Famille 10 pers., Communauté 10+ pers.)
  fastify.get('/plans', async () => {
    return {
      paymentGatewayEnabled: isSasPayEnabled(),
      paymentProvider: isSasPayEnabled() ? 'SASPAY' : 'PREVIEW',
      paymentMode: getSasPayMode(),
      categories: [
        { code: 'SOLO', label: 'Solo', membersLabel: '1 personne', maxMembers: 1 },
        { code: 'FAMILLE', label: 'Famille', membersLabel: 'Jusqu’à 10 personnes', maxMembers: 10 },
        { code: 'COMMUNAUTE', label: 'Communauté', membersLabel: '11 à 30 personnes', maxMembers: 30 },
        { code: 'ENTREPRISE', label: 'Entreprise', membersLabel: '31 à 100 employés (+100 devis)', maxMembers: 100 }
      ],
      plans: PASS_PLANS,
      freeFeatures: [
        'Suivi quotidien de votre budget',
        '1 mode de suivi des dépenses (Poches guidées ou Saisie libre)',
        'Saisie rapide des dépenses',
        'Jauge du disponible du jour'
      ],
      proFeatures: [
        'Tableau de bord avancé & courbes 7 jours',
        'Audit IA & détection des économies',
        'Synchronisation cloud multi-appareils',
        'Exports PDF et Word de vos bilans'
      ]
    };
  });

  // 2. Statut d'abonnement courant (Pass personnel OU membre d'un groupe Famille / Communauté)
  fastify.get('/status', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };

    try {
      await ensureSubscriptionSchema();
      const rows = await query(
        `SELECT subscription_tier, subscription_plan, subscription_expires_at, currency
         FROM users WHERE id = $1`,
        [userId]
      );

      if (rows.length === 0) {
        return reply.status(404).send({ error: 'Utilisateur introuvable' });
      }

      const personalSnap = computeSubscriptionSnapshot(rows[0]);
      const group = await fetchUserGroupInfo(userId);

      // Si l'utilisateur appartient à un groupe actif (Famille ou Communauté), il hérite du statut Pro
      let effectiveSnap = personalSnap;
      if (group) {
        const groupSnap = computeSubscriptionSnapshot({
          subscription_tier: 'PRO',
          subscription_plan: group.planCode,
          subscription_expires_at: group.expiresAt
        });
        if (groupSnap.isPro && (!personalSnap.isPro || new Date(group.expiresAt).getTime() > new Date(personalSnap.expiresAt || 0).getTime())) {
          effectiveSnap = groupSnap;
        }
      }

      if (!effectiveSnap.isPro && rows[0].subscription_tier === 'PRO') {
        await query(
          `UPDATE users SET subscription_tier = 'FREE', updated_at = NOW() WHERE id = $1`,
          [userId]
        );
      }

      const history = await query(
        `SELECT id, plan_code AS "planCode", category, duration_days AS "durationDays",
                max_members AS "maxMembers", amount, currency, provider, status,
                starts_at AS "startsAt", expires_at AS "expiresAt", created_at AS "createdAt"
         FROM subscription_passes
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 10`,
        [userId]
      );

      return {
        ...effectiveSnap,
        group,
        currency: rows[0].currency || 'FCFA',
        history
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur récupération statut Pro', details: err.message });
    }
  });

  // 3. Activer ou renouveler un Pass prépayé (Solo, Famille 10 pers., ou Communauté 10+ pers.)
  fastify.post('/activate-pass', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };
    const { planCode, currency = 'FCFA', groupName } = (request.body as {
      planCode?: string;
      currency?: string;
      groupName?: string;
    }) || {};

    const plan = PASS_PLANS.find(p => p.code === planCode);
    if (!plan) {
      return reply.status(400).send({ error: 'Code Pass invalide' });
    }

    try {
      await ensureSubscriptionSchema();
      const userRows = await query(
        `SELECT username, email, subscription_tier, subscription_plan, subscription_expires_at, currency
         FROM users WHERE id = $1`,
        [userId]
      );

      if (userRows.length === 0) {
        return reply.status(404).send({ error: 'Utilisateur introuvable' });
      }

      const now = new Date();
      const currentExpiry = userRows[0].subscription_expires_at
        ? new Date(userRows[0].subscription_expires_at)
        : null;

      // Cumul intelligent des jours restants lors d'un renouvellement anticipé
      const baseDate = currentExpiry && currentExpiry.getTime() > now.getTime()
        ? currentExpiry
        : now;
      const newExpiry = new Date(baseDate.getTime() + plan.durationDays * 24 * 60 * 60 * 1000);

      const resolvedCurrency = (['FCFA', 'EUR', 'USD', 'CHF'].includes(currency) ? currency : 'FCFA') as keyof PassPlanDefinition['prices'];
      const amount = plan.prices[resolvedCurrency] ?? plan.prices.FCFA;
      const txRef = `PREVIEW_${plan.code}_${Date.now()}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

      await query(
        `INSERT INTO subscription_passes (user_id, plan_code, category, duration_days, max_members, amount, currency, provider, transaction_ref, status, starts_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'MANUAL_PREVIEW', $8, 'ACTIVE', $9, $10)`,
        [userId, plan.code, plan.category, plan.durationDays, plan.maxMembers, amount, resolvedCurrency, txRef, baseDate.toISOString(), newExpiry.toISOString()]
      );

      await query(
        `UPDATE users
         SET subscription_tier = 'PRO',
             subscription_plan = $1,
             subscription_expires_at = $2,
             updated_at = NOW()
         WHERE id = $3`,
        [plan.code, newExpiry.toISOString(), userId]
      );

      // Si Pass FAMILLE, COMMUNAUTÉ ou ENTREPRISE : créer ou prolonger le groupe partagé + code d'invitation
      if (plan.category === 'FAMILLE' || plan.category === 'COMMUNAUTE' || plan.category === 'ENTREPRISE') {
        const existingOwned = await query(
          `SELECT id, invite_code FROM subscription_groups WHERE owner_user_id = $1 ORDER BY created_at DESC LIMIT 1`,
          [userId]
        );
        const ownerLabel = userRows[0].username || userRows[0].email?.split('@')[0] || 'Budgéo';
        const defaultName = plan.category === 'FAMILLE'
          ? `Famille ${ownerLabel}`
          : plan.category === 'ENTREPRISE'
            ? `Entreprise ${ownerLabel}`
            : `Communauté ${ownerLabel}`;

        let groupId: string;
        if (existingOwned.length > 0) {
          groupId = existingOwned[0].id;
          await query(
            `UPDATE subscription_groups
             SET category = $1,
                 max_members = $2,
                 plan_code = $3,
                 expires_at = $4,
                 name = COALESCE($5, name),
                 updated_at = NOW()
             WHERE id = $6`,
            [plan.category, plan.maxMembers, plan.code, newExpiry.toISOString(), groupName?.trim() || null, groupId]
          );
        } else {
          const inviteCode = generateInviteCode(plan.category);
          const inserted = await query(
            `INSERT INTO subscription_groups (owner_user_id, category, name, invite_code, max_members, plan_code, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING id`,
            [userId, plan.category, groupName?.trim() || defaultName, inviteCode, plan.maxMembers, plan.code, newExpiry.toISOString()]
          );
          groupId = inserted[0].id;
        }

        await query(
          `INSERT INTO subscription_group_members (group_id, user_id, role)
           VALUES ($1, $2, 'OWNER')
           ON CONFLICT (group_id, user_id) DO NOTHING`,
          [groupId, userId]
        );
      }

      const group = await fetchUserGroupInfo(userId);
      const snapshot = computeSubscriptionSnapshot({
        subscription_tier: 'PRO',
        subscription_plan: plan.code,
        subscription_expires_at: newExpiry
      });

      return {
        success: true,
        message: `${plan.name} activé jusqu'au ${newExpiry.toLocaleDateString('fr-FR')}`,
        ...snapshot,
        group
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur activation du Pass', details: err.message });
    }
  });

  // 4. Rejoindre un groupe Famille (max 10 pers.) ou Communauté (10+ pers.) via code d'invitation
  fastify.post('/join-group', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };
    const { inviteCode } = (request.body as { inviteCode?: string }) || {};
    const cleanCode = (inviteCode || '').trim().toUpperCase();

    if (!cleanCode) {
      return reply.status(400).send({ error: 'Veuillez saisir un code d’invitation valide.' });
    }

    try {
      await ensureSubscriptionSchema();
      const groups = await query(
        `SELECT id, category, name, max_members AS "maxMembers", plan_code AS "planCode", expires_at AS "expiresAt"
         FROM subscription_groups
         WHERE UPPER(invite_code) = $1
         LIMIT 1`,
        [cleanCode]
      );

      if (groups.length === 0) {
        return reply.status(404).send({ error: 'Code d’invitation introuvable.' });
      }

      const g = groups[0];
      if (new Date(g.expiresAt).getTime() <= Date.now()) {
        return reply.status(400).send({ error: 'Ce Pass de groupe a expiré. Demandez au gestionnaire de le renouveler.' });
      }

      const existingMember = await query(
        `SELECT id FROM subscription_group_members WHERE group_id = $1 AND user_id = $2`,
        [g.id, userId]
      );

      if (existingMember.length === 0) {
        const countRows = await query(
          `SELECT COUNT(*)::int AS cnt FROM subscription_group_members WHERE group_id = $1`,
          [g.id]
        );
        const currentCount = countRows[0]?.cnt || 0;

        const maxCap = Number(g.maxMembers || (g.category === 'FAMILLE' ? 10 : g.category === 'COMMUNAUTE' ? 30 : 100));

        if (currentCount >= maxCap) {
          if (g.category === 'FAMILLE') {
            return reply.status(400).send({
              error: 'Ce Pass Famille a atteint sa limite de 10 personnes. Passez au Pass Communauté (jusqu’à 30 personnes).'
            });
          }
          if (g.category === 'COMMUNAUTE') {
            return reply.status(400).send({
              error: 'Ce Pass Communauté a atteint sa limite de 30 personnes. Passez au Pass Entreprise (jusqu’à 100 employés).'
            });
          }
          return reply.status(400).send({
            error: `Ce Pass Entreprise a atteint sa limite de ${maxCap} employés. Contactez le support (+225 01 42 95 84 96) pour étendre votre capacité.`
          });
        }

        await query(
          `INSERT INTO subscription_group_members (group_id, user_id, role)
           VALUES ($1, $2, 'MEMBER')
           ON CONFLICT (group_id, user_id) DO NOTHING`,
          [g.id, userId]
        );
      }

      const group = await fetchUserGroupInfo(userId);
      const snapshot = computeSubscriptionSnapshot({
        subscription_tier: 'PRO',
        subscription_plan: g.planCode,
        subscription_expires_at: g.expiresAt
      });

      return {
        success: true,
        message: `Bienvenue dans ${g.name} ! Votre accès Budgéo Pro est actif.`,
        ...snapshot,
        group
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur lors de la liaison au groupe', details: err.message });
    }
  });

  // 5. Retirer un membre d'un groupe (réservé au gestionnaire OWNER)
  fastify.delete('/group/members/:memberId', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };
    const { memberId } = request.params as { memberId: string };

    try {
      await ensureSubscriptionSchema();
      const owned = await query(
        `SELECT id FROM subscription_groups WHERE owner_user_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [userId]
      );
      if (owned.length === 0) {
        return reply.status(403).send({ error: 'Seul le gestionnaire du Pass peut retirer un membre.' });
      }

      await query(
        `DELETE FROM subscription_group_members WHERE id = $1 AND group_id = $2 AND role <> 'OWNER'`,
        [memberId, owned[0].id]
      );

      const group = await fetchUserGroupInfo(userId);
      return { success: true, group };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur retrait du membre', details: err.message });
    }
  });

  // 6. Simulation d'état (mode prévisualisation sans paiement)
  fastify.post('/simulate', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };
    const { mode } = (request.body as { mode?: 'FREE' | 'EXPIRING_SOON' | 'EXPIRED' }) || {};

    try {
      await ensureSubscriptionSchema();
      const now = new Date();

      if (mode === 'FREE') {
        await query(
          `UPDATE users
           SET subscription_tier = 'FREE', subscription_plan = 'FREE', subscription_expires_at = NULL, updated_at = NOW()
           WHERE id = $1`,
          [userId]
        );
        await query(`DELETE FROM subscription_group_members WHERE user_id = $1`, [userId]);
        await query(`DELETE FROM subscription_groups WHERE owner_user_id = $1`, [userId]);
      } else if (mode === 'EXPIRING_SOON') {
        const inTwoDays = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
        await query(
          `UPDATE users
           SET subscription_tier = 'PRO',
               subscription_plan = CASE WHEN subscription_plan IS NULL OR subscription_plan = 'FREE' THEN 'PASS_1M' ELSE subscription_plan END,
               subscription_expires_at = $1,
               updated_at = NOW()
           WHERE id = $2`,
          [inTwoDays.toISOString(), userId]
        );
        await query(
          `UPDATE subscription_groups SET expires_at = $1, updated_at = NOW() WHERE owner_user_id = $2`,
          [inTwoDays.toISOString(), userId]
        );
      } else if (mode === 'EXPIRED') {
        const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        await query(
          `UPDATE users
           SET subscription_tier = 'FREE',
               subscription_plan = CASE WHEN subscription_plan IS NULL OR subscription_plan = 'FREE' THEN 'PASS_1M' ELSE subscription_plan END,
               subscription_expires_at = $1,
               updated_at = NOW()
           WHERE id = $2`,
          [yesterday.toISOString(), userId]
        );
        await query(
          `UPDATE subscription_groups SET expires_at = $1, updated_at = NOW() WHERE owner_user_id = $2`,
          [yesterday.toISOString(), userId]
        );
      } else {
        return reply.status(400).send({ error: 'Mode de simulation invalide' });
      }

      const rows = await query(
        `SELECT subscription_tier, subscription_plan, subscription_expires_at FROM users WHERE id = $1`,
        [userId]
      );
      const group = await fetchUserGroupInfo(userId);
      return {
        success: true,
        ...computeSubscriptionSnapshot(rows[0]),
        group
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur simulation', details: err.message });
    }
  });
};
