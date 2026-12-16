import crypto from 'crypto';
import { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { query } from '../db/pool';
import {
  PASS_PLANS,
  PassPlanCode,
  applyPassActivation,
  computeSubscriptionSnapshot,
  ensureSubscriptionSchema,
  getSasPayMode,
  isSasPayEnabled
} from './subscriptions';
import { generateTemporaryPassword, hashPassword } from '../utils/password';

function getAdminAccessKey(): string {
  return (process.env.ADMIN_ACCESS_KEY || 'BudgeoAdmin2026!').trim();
}

function safeCompareSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided || '', 'utf8');
  const b = Buffer.from(expected || '', 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export const adminApiRoutes: FastifyPluginAsync = async (fastify) => {
  const requireSuperAdmin = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await request.jwtVerify();
      const payload = request.user as { role?: string };
      if (payload?.role !== 'SUPER_ADMIN') {
        return reply.status(403).send({ error: 'Accès réservé au Super-Admin Budgéo' });
      }
    } catch {
      return reply.status(401).send({ error: 'Session Super-Admin expirée ou invalide' });
    }
  };

  // 1. Connexion Super-Admin
  fastify.post('/login', async (request, reply) => {
    const { accessKey } = (request.body as { accessKey?: string }) || {};
    const expected = getAdminAccessKey();

    if (!safeCompareSecret((accessKey || '').trim(), expected)) {
      return reply.status(401).send({ error: 'Clé d’accès Super-Admin incorrecte' });
    }

    const token = fastify.jwt.sign(
      { role: 'SUPER_ADMIN', issuedAt: Date.now() },
      { expiresIn: '12h' }
    );

    return {
      success: true,
      token,
      usingDefaultKey: !process.env.ADMIN_ACCESS_KEY
    };
  });

  // 2. Vue d'ensemble (KPIs globaux)
  fastify.get('/overview', { onRequest: [requireSuperAdmin] }, async (_request, reply) => {
    try {
      await ensureSubscriptionSchema();

      const [userStats, groupStats, paymentStats] = await Promise.all([
        query(`
          SELECT
            COUNT(*)::int AS "totalUsers",
            COUNT(*) FILTER (WHERE subscription_tier = 'PRO' AND subscription_expires_at > NOW())::int AS "proUsers",
            COUNT(*) FILTER (WHERE subscription_tier <> 'PRO' OR subscription_expires_at IS NULL OR subscription_expires_at <= NOW())::int AS "freeUsers",
            COUNT(*) FILTER (WHERE subscription_tier = 'PRO' AND subscription_expires_at > NOW() AND subscription_expires_at <= NOW() + INTERVAL '3 days')::int AS "expiringSoonUsers",
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS "newLast7Days"
          FROM users
        `),
        query(`
          SELECT
            COUNT(*)::int AS "totalGroups",
            COUNT(*) FILTER (WHERE expires_at > NOW())::int AS "activeGroups",
            COUNT(*) FILTER (WHERE category = 'FAMILLE' AND expires_at > NOW())::int AS "activeFamilleGroups",
            COUNT(*) FILTER (WHERE category = 'COMMUNAUTE' AND expires_at > NOW())::int AS "activeCommunauteGroups",
            COUNT(*) FILTER (WHERE category = 'ENTREPRISE' AND expires_at > NOW())::int AS "activeEntrepriseGroups"
          FROM subscription_groups
        `),
        query(`
          SELECT
            COUNT(*) FILTER (WHERE provider = 'SASPAY' AND status = 'ACTIVE')::int AS "saspayPaidCount",
            COALESCE(SUM(amount) FILTER (WHERE provider = 'SASPAY' AND status = 'ACTIVE' AND currency IN ('XOF', 'FCFA')), 0)::numeric AS "saspayRevenueXof",
            COUNT(*) FILTER (WHERE status = 'PENDING')::int AS "pendingPayments"
          FROM subscription_passes
        `)
      ]);

      return {
        users: userStats[0],
        groups: groupStats[0],
        payments: {
          saspayPaidCount: Number(paymentStats[0]?.saspayPaidCount || 0),
          saspayRevenueXof: Number(paymentStats[0]?.saspayRevenueXof || 0),
          pendingPayments: Number(paymentStats[0]?.pendingPayments || 0)
        },
        saspay: {
          enabled: isSasPayEnabled(),
          mode: getSasPayMode()
        },
        plans: PASS_PLANS
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur chargement KPIs', details: err.message });
    }
  });

  // 3. Liste et recherche des comptes utilisateurs
  fastify.get('/users', { onRequest: [requireSuperAdmin] }, async (request, reply) => {
    const { search = '', filter = 'ALL' } = (request.query as { search?: string; filter?: string }) || {};
    const q = search.trim();

    try {
      await ensureSubscriptionSchema();

      const params: any[] = [];
      const whereParts: string[] = [];

      if (q) {
        params.push(`%${q}%`);
        whereParts.push(`(LOWER(COALESCE(u.username, '')) LIKE LOWER($${params.length}) OR LOWER(COALESCE(u.email, '')) LIKE LOWER($${params.length}))`);
      }

      if (filter === 'PRO') {
        whereParts.push(`(u.subscription_tier = 'PRO' AND u.subscription_expires_at > NOW())`);
      } else if (filter === 'FREE') {
        whereParts.push(`(u.subscription_tier <> 'PRO' OR u.subscription_expires_at IS NULL OR u.subscription_expires_at <= NOW())`);
      } else if (filter === 'EXPIRING') {
        whereParts.push(`(u.subscription_tier = 'PRO' AND u.subscription_expires_at > NOW() AND u.subscription_expires_at <= NOW() + INTERVAL '3 days')`);
      }

      const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';

      const rows = await query(
        `SELECT
           u.id,
           u.username,
           u.email,
           u.currency,
           u.pay_frequency AS "payFrequency",
           u.tracking_mode AS "trackingMode",
           u.subscription_tier AS "subscriptionTier",
           u.subscription_plan AS "subscriptionPlan",
           u.subscription_expires_at AS "subscriptionExpiresAt",
           u.created_at AS "createdAt",
           u.updated_at AS "updatedAt",
           (SELECT COUNT(*)::int FROM expenses e WHERE e.user_id = u.id) AS "expensesCount",
           (SELECT g.invite_code FROM subscription_group_members m
              JOIN subscription_groups g ON g.id = m.group_id
              WHERE m.user_id = u.id ORDER BY g.expires_at DESC LIMIT 1) AS "groupInviteCode",
           (SELECT g.category FROM subscription_group_members m
              JOIN subscription_groups g ON g.id = m.group_id
              WHERE m.user_id = u.id ORDER BY g.expires_at DESC LIMIT 1) AS "groupCategory"
         FROM users u
         ${whereSql}
         ORDER BY u.updated_at DESC NULLS LAST, u.created_at DESC
         LIMIT 200`,
        params
      );

      const users = rows.map(r => {
        const snap = computeSubscriptionSnapshot({
          subscription_tier: r.subscriptionTier,
          subscription_plan: r.subscriptionPlan,
          subscription_expires_at: r.subscriptionExpiresAt
        });
        return {
          ...r,
          effectiveTier: snap.tier,
          isPro: snap.isPro,
          daysRemaining: snap.daysRemaining,
          isExpiringSoon: snap.isExpiringSoon,
          category: r.groupCategory || snap.category
        };
      });

      return { users, total: users.length };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur chargement utilisateurs', details: err.message });
    }
  });

  // 4. Réinitialiser le mot de passe d'un utilisateur (sécurisé : génère ou définit un mot de passe temporaire)
  fastify.post('/users/:id/reset-password', { onRequest: [requireSuperAdmin] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { newPassword } = (request.body as { newPassword?: string }) || {};

    try {
      const userRows = await query(`SELECT id, username, email FROM users WHERE id = $1`, [id]);
      if (userRows.length === 0) {
        return reply.status(404).send({ error: 'Compte introuvable' });
      }

      const finalPassword = (newPassword || '').trim() || generateTemporaryPassword();
      if (finalPassword.length < 4) {
        return reply.status(400).send({ error: 'Le mot de passe doit contenir au moins 4 caractères.' });
      }

      const hashed = hashPassword(finalPassword);
      await query(
        `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
        [hashed, id]
      );

      return {
        success: true,
        userId: id,
        identifier: userRows[0].username || userRows[0].email,
        temporaryPassword: finalPassword,
        message: 'Mot de passe réinitialisé avec succès.'
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur réinitialisation mot de passe', details: err.message });
    }
  });

  // 5. Activer / prolonger manuellement un Pass Pro (ou repasser en Gratuit)
  fastify.post('/users/:id/grant-pass', { onRequest: [requireSuperAdmin] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { planCode, groupName } = (request.body as { planCode?: string; groupName?: string }) || {};

    try {
      await ensureSubscriptionSchema();

      if (planCode === 'FREE') {
        await query(
          `UPDATE users
           SET subscription_tier = 'FREE', subscription_plan = 'FREE', subscription_expires_at = NULL, updated_at = NOW()
           WHERE id = $1`,
          [id]
        );
        await query(`DELETE FROM subscription_group_members WHERE user_id = $1`, [id]);
        await query(`DELETE FROM subscription_groups WHERE owner_user_id = $1`, [id]);
        return { success: true, message: 'Compte repassé en Offre Gratuite.' };
      }

      const plan = PASS_PLANS.find(p => p.code === planCode);
      if (!plan) {
        return reply.status(400).send({ error: 'Code Pass invalide' });
      }

      const activation = await applyPassActivation({
        userId: id,
        planCode: plan.code as PassPlanCode,
        groupName
      });

      const txRef = `ADMIN_${plan.code}_${Date.now()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      await query(
        `INSERT INTO subscription_passes (
           user_id, plan_code, category, duration_days, max_members,
           amount, currency, provider, transaction_ref, status, starts_at, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'XOF', 'ADMIN_GRANT', $7, 'ACTIVE', $8, $9)`,
        [
          id,
          plan.code,
          plan.category,
          plan.durationDays,
          plan.maxMembers,
          plan.prices.FCFA,
          txRef,
          activation.startsAt.toISOString(),
          activation.expiresAt.toISOString()
        ]
      );

      return {
        success: true,
        message: `${plan.name} activé jusqu’au ${activation.expiresAt.toLocaleDateString('fr-FR')}`,
        snapshot: activation.snapshot,
        group: activation.group
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur attribution du Pass', details: err.message });
    }
  });

  // 6. Supprimer un compte utilisateur (ex. comptes de test)
  fastify.delete('/users/:id', { onRequest: [requireSuperAdmin] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      await query(`DELETE FROM users WHERE id = $1`, [id]);
      return { success: true, message: 'Compte supprimé définitivement.' };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur suppression compte', details: err.message });
    }
  });

  // 7. Historique des paiements & Pass
  fastify.get('/payments', { onRequest: [requireSuperAdmin] }, async (_request, reply) => {
    try {
      await ensureSubscriptionSchema();
      const rows = await query(`
        SELECT
          p.id,
          u.username,
          u.email,
          p.plan_code AS "planCode",
          p.category,
          p.duration_days AS "durationDays",
          p.amount,
          p.currency,
          p.provider,
          p.transaction_ref AS "transactionRef",
          p.status,
          p.expires_at AS "expiresAt",
          p.created_at AS "createdAt"
        FROM subscription_passes p
        JOIN users u ON u.id = p.user_id
        ORDER BY p.created_at DESC
        LIMIT 80
      `);
      return { payments: rows };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur chargement paiements', details: err.message });
    }
  });

  // 8. Groupes Famille & Communauté
  fastify.get('/groups', { onRequest: [requireSuperAdmin] }, async (_request, reply) => {
    try {
      await ensureSubscriptionSchema();
      const rows = await query(`
        SELECT
          g.id,
          g.name,
          g.category,
          g.invite_code AS "inviteCode",
          g.max_members AS "maxMembers",
          g.plan_code AS "planCode",
          g.expires_at AS "expiresAt",
          g.created_at AS "createdAt",
          COALESCE(u.username, u.email, 'Titulaire') AS "ownerName",
          (SELECT COUNT(*)::int FROM subscription_group_members m WHERE m.group_id = g.id) AS "memberCount"
        FROM subscription_groups g
        JOIN users u ON u.id = g.owner_user_id
        ORDER BY g.created_at DESC
        LIMIT 80
      `);
      return { groups: rows };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur chargement groupes', details: err.message });
    }
  });
};

// Page Web autonome Super-Admin Budgéo servie sur GET /admin
export const adminUiRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/admin', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Budgéo — Espace Super-Admin</title>
  <style>
    :root {
      --bg: #07142B;
      --surface: #0E1F40;
      --card: #132852;
      --border: rgba(148, 163, 184, 0.22);
      --royal: #25509F;
      --gold: #C5A14D;
      --green: #10B981;
      --red: #F43F5E;
      --cyan: #38BDF8;
      --text: #F8FAFC;
      --muted: #94A3B8;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg); color: var(--text); min-height: 100vh;
    }
    .login-wrap {
      min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px;
    }
    .login-card {
      width: 100%; max-width: 400px; background: var(--surface);
      border: 1.5px solid var(--gold); border-radius: 20px; padding: 28px 24px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    }
    .login-card h1 { margin: 0 0 6px; font-size: 22px; }
    .login-card p { margin: 0 0 18px; color: var(--muted); font-size: 13px; line-height: 1.5; }
    input, select {
      width: 100%; background: #091732; color: var(--text);
      border: 1px solid var(--border); border-radius: 10px;
      padding: 11px 12px; font-size: 14px; outline: none;
    }
    input:focus, select:focus { border-color: var(--gold); }
    button {
      cursor: pointer; border: none; border-radius: 10px; font-weight: 700; font-size: 13px;
      padding: 10px 14px; transition: opacity .15s;
    }
    button:hover { opacity: 0.9; }
    .btn-gold { background: var(--gold); color: #07142B; }
    .btn-royal { background: var(--royal); color: #FFFFFF; }
    .btn-green { background: rgba(16, 185, 129, 0.18); color: #34D399; border: 1px solid rgba(16, 185, 129, 0.4); }
    .btn-danger { background: rgba(244, 63, 94, 0.16); color: #FB7185; border: 1px solid rgba(244, 63, 94, 0.35); }
    .btn-ghost { background: rgba(255,255,255,0.06); color: var(--text); border: 1px solid var(--border); }
    .btn-sm { padding: 6px 10px; font-size: 11.5px; border-radius: 8px; }
    .topbar {
      background: var(--surface); border-bottom: 1px solid var(--border);
      padding: 14px 22px; display: flex; align-items: center; justify-content: space-between;
      flex-wrap: wrap; gap: 10px; position: sticky; top: 0; z-index: 20;
    }
    .brand { display: flex; align-items: center; gap: 10px; }
    .brand-title { font-size: 18px; font-weight: 900; }
    .pill {
      display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 800;
      padding: 4px 10px; border-radius: 99px; border: 1px solid var(--border);
    }
    .pill-pro { background: rgba(197, 161, 77, 0.2); color: #FDE68A; border-color: var(--gold); }
    .pill-free { background: rgba(148, 163, 184, 0.12); color: var(--muted); }
    .pill-ok { background: rgba(16, 185, 129, 0.18); color: #34D399; border-color: rgba(16, 185, 129, 0.4); }
    .pill-warn { background: rgba(245, 158, 11, 0.2); color: #FBBF24; border-color: rgba(245, 158, 11, 0.45); }
    .pill-err { background: rgba(244, 63, 94, 0.18); color: #FB7185; border-color: rgba(244, 63, 94, 0.4); }
    .container { max-width: 1220px; margin: 0 auto; padding: 20px; }
    .kpis {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 12px; margin-bottom: 20px;
    }
    .kpi {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 16px; padding: 15px 16px;
    }
    .kpi-label { font-size: 11px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.5px; }
    .kpi-val { font-size: 24px; font-weight: 900; margin-top: 6px; }
    .kpi-sub { font-size: 11.5px; color: var(--muted); margin-top: 4px; }
    .tabs { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 16px; }
    .tab-btn { background: var(--surface); color: var(--muted); border: 1px solid var(--border); padding: 9px 16px; }
    .tab-btn.active { background: var(--royal); color: #FFFFFF; border-color: var(--gold); }
    .toolbar { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; align-items: center; }
    .toolbar input { max-width: 320px; }
    .table-wrap {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 16px; overflow-x: auto;
    }
    table { width: 100%; border-collapse: collapse; min-width: 820px; }
    th {
      text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px;
      color: var(--muted); padding: 12px 14px; border-bottom: 1px solid var(--border);
      background: rgba(255,255,255,0.02); white-space: nowrap;
    }
    td { padding: 11px 14px; border-bottom: 1px solid rgba(148,163,184,0.1); font-size: 13px; vertical-align: middle; }
    tr:last-child td { border-bottom: none; }
    .actions-cell { display: flex; gap: 6px; flex-wrap: nowrap; align-items: center; }
    .actions-cell button { white-space: nowrap; }
    .toast {
      position: fixed; bottom: 20px; right: 20px; background: #0E2A47;
      border: 1.5px solid var(--green); color: #ECFDF5; padding: 12px 16px;
      border-radius: 12px; font-size: 13px; font-weight: 700; z-index: 99;
      box-shadow: 0 12px 30px rgba(0,0,0,0.45); display: none; max-width: 420px;
    }
    .modal-bg {
      position: fixed; inset: 0; background: rgba(4, 10, 24, 0.8);
      display: none; align-items: center; justify-content: center; padding: 16px; z-index: 60;
    }
    .modal-box {
      width: 100%; max-width: 450px; background: var(--surface);
      border: 1.5px solid var(--gold); border-radius: 18px; padding: 22px;
    }
    .modal-box h3 { margin: 0 0 6px; font-size: 17px; }
    .modal-box p { margin: 0 0 14px; font-size: 12.5px; color: var(--muted); line-height: 1.5; }
    .pwd-result {
      background: rgba(16, 185, 129, 0.14); border: 1.5px solid var(--green);
      border-radius: 12px; padding: 12px; margin: 12px 0; text-align: center;
    }
    .pwd-code { font-size: 20px; font-weight: 900; color: #34D399; letter-spacing: 1px; margin: 6px 0; }
    .hidden { display: none !important; }
    .err-msg { color: #FB7185; font-size: 12.5px; margin-top: 10px; font-weight: 700; }
    .muted { color: var(--muted); font-size: 11.5px; }
  </style>
</head>
<body>
  <!-- Écran Connexion -->
  <div id="loginView" class="login-wrap">
    <div class="login-card">
      <h1>👑 Budgéo Super-Admin</h1>
      <p>Connectez-vous avec votre clé administrateur pour gérer vos comptes utilisateurs, réinitialiser un mot de passe et suivre vos Pass SasPay.</p>
      <label style="font-size:11px;font-weight:800;color:#94A3B8;display:block;margin-bottom:6px;">CLÉ D'ACCÈS SUPER-ADMIN</label>
      <input id="adminKeyInput" type="password" placeholder="Entrez votre clé ADMIN_ACCESS_KEY..." />
      <button id="loginBtn" class="btn-gold" style="width:100%;margin-top:14px;padding:12px;">Se connecter à l’espace Admin</button>
      <div id="loginErr" class="err-msg"></div>
    </div>
  </div>

  <!-- Dashboard Principal -->
  <div id="appView" class="hidden">
    <div class="topbar">
      <div class="brand">
        <span style="font-size:22px;">👑</span>
        <div>
          <div class="brand-title">Budgéo — Super-Admin</div>
          <div class="muted">Gestion comptes, mots de passe, Pass Pro &amp; SasPay</div>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span id="saspayPill" class="pill pill-ok">SasPay</span>
        <button class="btn-ghost btn-sm" onclick="refreshAll()">🔄 Actualiser</button>
        <button class="btn-danger btn-sm" onclick="logout()">Déconnexion</button>
      </div>
    </div>

    <div class="container">
      <div class="kpis" id="kpisGrid"></div>

      <div class="tabs">
        <button class="tab-btn active" data-tab="users" onclick="switchTab('users')">👥 Utilisateurs &amp; Mots de passe</button>
        <button class="tab-btn" data-tab="payments" onclick="switchTab('payments')">💳 Paiements &amp; Pass</button>
        <button class="tab-btn" data-tab="groups" onclick="switchTab('groups')">👨‍👩‍👧‍👦 Groupes Famille / Comm. / Entreprise</button>
      </div>

      <!-- Onglet Utilisateurs -->
      <div id="tab-users">
        <div class="toolbar">
          <input id="userSearch" type="text" placeholder="🔍 Rechercher un pseudo ou email (ex: marck2, rich2)..." oninput="debouncedLoadUsers()" />
          <select id="userFilter" style="max-width:210px;" onchange="loadUsers()">
            <option value="ALL">Tous les comptes</option>
            <option value="PRO">👑 Pro actifs uniquement</option>
            <option value="FREE">🌱 Offre Gratuite</option>
            <option value="EXPIRING">⏳ Expirent sous 3 jours (J-3)</option>
          </select>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Utilisateur</th>
                <th>Profil</th>
                <th>Statut &amp; Pass</th>
                <th>Expiration</th>
                <th>Activité</th>
                <th>Actions rapides</th>
              </tr>
            </thead>
            <tbody id="usersTbody"></tbody>
          </table>
        </div>
      </div>

      <!-- Onglet Paiements -->
      <div id="tab-payments" class="hidden">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Utilisateur</th>
                <th>Pass</th>
                <th>Montant</th>
                <th>Source</th>
                <th>Statut</th>
                <th>Expire le</th>
              </tr>
            </thead>
            <tbody id="paymentsTbody"></tbody>
          </table>
        </div>
      </div>

      <!-- Onglet Groupes -->
      <div id="tab-groups" class="hidden">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Groupe</th>
                <th>Catégorie</th>
                <th>Titulaire</th>
                <th>Code d'invitation</th>
                <th>Membres</th>
                <th>Expire le</th>
              </tr>
            </thead>
            <tbody id="groupsTbody"></tbody>
          </table>
        </div>
      </div>
    </div>
  </div>

  <!-- Modal Reset Mot de Passe -->
  <div id="pwdModal" class="modal-bg">
    <div class="modal-box">
      <h3>🔑 Réinitialiser le mot de passe</h3>
      <p id="pwdModalSub">Définissez un nouveau mot de passe temporaire pour cet utilisateur (ou laissez vide pour en générer un automatiquement). Par sécurité, les anciens mots de passe sont chiffrés.</p>
      <label style="font-size:11px;font-weight:800;color:#94A3B8;display:block;margin-bottom:6px;">NOUVEAU MOT DE PASSE (OPTIONNEL)</label>
      <input id="newPwdInput" type="text" placeholder="Laissez vide pour génération auto (ex: Budgeo-4829KM)" />
      <div id="pwdResultBox" class="pwd-result hidden">
        <div class="muted">Nouveau mot de passe actif — cliquez pour copier :</div>
        <div id="pwdResultCode" class="pwd-code"></div>
        <button class="btn-royal btn-sm" onclick="copyResetPwd()">📋 Copier le mot de passe</button>
      </div>
      <div style="display:flex;gap:8px;margin-top:16px;justify-content:flex-end;">
        <button class="btn-ghost" onclick="closeModal('pwdModal')">Fermer</button>
        <button class="btn-gold" onclick="confirmResetPassword()">🔑 Réinitialiser maintenant</button>
      </div>
    </div>
  </div>

  <!-- Modal Offrir / Gérer un Pass -->
  <div id="passModal" class="modal-bg">
    <div class="modal-box">
      <h3>👑 Gérer le Pass Budgéo Pro</h3>
      <p id="passModalSub">Activez, prolongez ou révoquez le Pass Pro de cet utilisateur.</p>
      <label style="font-size:11px;font-weight:800;color:#94A3B8;display:block;margin-bottom:6px;">FORMULE À APPLIQUER</label>
      <select id="grantPlanSelect">
        <option value="PASS_1M">👤 Pass Solo 1 mois (30j — 500 FCFA)</option>
        <option value="PASS_3M">👤 Pass Solo 3 mois (90j — 1 250 FCFA)</option>
        <option value="PASS_1Y">👤 Pass Solo 1 an (365j — 5 000 FCFA)</option>
        <option value="FAM_1M">👨‍👩‍👧‍👦 Pass Famille 1 mois (10 pers. — 2 000 FCFA)</option>
        <option value="FAM_3M">👨‍👩‍👧‍👦 Pass Famille 3 mois (10 pers. — 5 000 FCFA)</option>
        <option value="FAM_1Y">👨‍👩‍👧‍👦 Pass Famille 1 an (10 pers. — 20 000 FCFA)</option>
        <option value="COM_1M">🏘️ Pass Communauté 1 mois (max 30 pers. — 5 000 FCFA)</option>
        <option value="COM_3M">🏘️ Pass Communauté 3 mois (max 30 pers. — 12 500 FCFA)</option>
        <option value="COM_1Y">🏘️ Pass Communauté 1 an (max 30 pers. — 50 000 FCFA)</option>
        <option value="ENT_1M">🏢 Pass Entreprise 1 mois (31–100 emp. — 20 000 FCFA)</option>
        <option value="ENT_3M">🏢 Pass Entreprise 3 mois (31–100 emp. — 50 000 FCFA)</option>
        <option value="ENT_1Y">🏢 Pass Entreprise 1 an (31–100 emp. — 200 000 FCFA)</option>
        <option value="FREE">🌱 Repasser en Offre Gratuite</option>
      </select>
      <div style="display:flex;gap:8px;margin-top:16px;justify-content:flex-end;">
        <button class="btn-ghost" onclick="closeModal('passModal')">Annuler</button>
        <button class="btn-gold" onclick="confirmGrantPass()">✅ Appliquer le Pass</button>
      </div>
    </div>
  </div>

  <div id="toast" class="toast"></div>

  <script>
    let adminToken = sessionStorage.getItem('budgeo_admin_token') || '';
    let activeUserId = null;
    let activeUserLabel = '';
    let lastGeneratedPwd = '';
    let searchTimer = null;

    function showToast(msg, isError) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.style.borderColor = isError ? '#F43F5E' : '#10B981';
      el.style.display = 'block';
      clearTimeout(window.__toastTimer);
      window.__toastTimer = setTimeout(() => { el.style.display = 'none'; }, 4000);
    }

    async function api(path, opts = {}) {
      const res = await fetch('/api/v1/admin' + path, {
        ...opts,
        headers: {
          'Content-Type': 'application/json',
          ...(adminToken ? { Authorization: 'Bearer ' + adminToken } : {}),
          ...(opts.headers || {})
        }
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        logout();
        throw new Error(data.error || 'Session expirée');
      }
      if (!res.ok) throw new Error(data.error || 'Erreur serveur');
      return data;
    }

    document.getElementById('loginBtn').addEventListener('click', doLogin);
    document.getElementById('adminKeyInput').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });

    async function doLogin() {
      const key = document.getElementById('adminKeyInput').value.trim();
      const errEl = document.getElementById('loginErr');
      errEl.textContent = '';
      if (!key) { errEl.textContent = 'Veuillez saisir la clé Super-Admin.'; return; }
      try {
        const res = await fetch('/api/v1/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accessKey: key })
        });
        const data = await res.json();
        if (!res.ok) { errEl.textContent = data.error || 'Clé incorrecte'; return; }
        adminToken = data.token;
        sessionStorage.setItem('budgeo_admin_token', adminToken);
        enterDashboard();
      } catch (e) {
        errEl.textContent = 'Erreur de connexion au serveur.';
      }
    }

    function logout() {
      adminToken = '';
      sessionStorage.removeItem('budgeo_admin_token');
      document.getElementById('appView').classList.add('hidden');
      document.getElementById('loginView').classList.remove('hidden');
    }

    function enterDashboard() {
      document.getElementById('loginView').classList.add('hidden');
      document.getElementById('appView').classList.remove('hidden');
      refreshAll();
    }

    function switchTab(name) {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
      ['users', 'payments', 'groups'].forEach(t => {
        document.getElementById('tab-' + t).classList.toggle('hidden', t !== name);
      });
      if (name === 'payments') loadPayments();
      if (name === 'groups') loadGroups();
    }

    function fmtDate(d) {
      if (!d) return '—';
      try { return new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }); }
      catch { return '—'; }
    }

    function fmtFreq(f) {
      const map = { DAILY: 'Journalier', WEEKLY: 'Hebdo', BIWEEKLY: 'Quinzaine', SEMI_MONTHLY: 'Quinzaine', MONTHLY: 'Mensuel' };
      return map[f] || 'Mensuel';
    }

    function fmtTrack(m) {
      return m === 'FREE' ? 'Saisie libre' : 'Poches guidées';
    }

    function fmtPlan(code) {
      const map = {
        PASS_1M: 'Solo 1 mois', PASS_3M: 'Solo 3 mois', PASS_1Y: 'Solo 1 an',
        FAM_1M: 'Famille 1 mois', FAM_3M: 'Famille 3 mois', FAM_1Y: 'Famille 1 an',
        COM_1M: 'Comm. 1 mois', COM_3M: 'Comm. 3 mois', COM_1Y: 'Comm. 1 an',
        ENT_1M: 'Entreprise 1 mois', ENT_3M: 'Entreprise 3 mois', ENT_1Y: 'Entreprise 1 an'
      };
      return map[code] || code || 'Pro';
    }

    function fmtProvider(p) {
      if (p === 'SASPAY') return 'SasPay';
      if (p === 'ADMIN_GRANT') return 'Offert (Admin)';
      return 'Aperçu';
    }

    function fmtStatus(s) {
      if (s === 'ACTIVE') return 'Actif';
      if (s === 'PENDING') return 'En attente';
      if (s === 'FAILED') return 'Échoué';
      return s || '—';
    }

    function esc(s) {
      return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    async function refreshAll() {
      await Promise.all([loadOverview(), loadUsers(), loadPayments(), loadGroups()]);
    }

    async function loadOverview() {
      try {
        const d = await api('/overview');
        const pill = document.getElementById('saspayPill');
        pill.textContent = d.saspay.enabled
          ? ('SasPay ' + (d.saspay.mode === 'live' ? 'LIVE 🟢' : 'SANDBOX 🧪'))
          : 'SasPay non configuré';
        pill.className = 'pill ' + (d.saspay.enabled ? (d.saspay.mode === 'live' ? 'pill-ok' : 'pill-warn') : 'pill-free');

        document.getElementById('kpisGrid').innerHTML = [
          { label: 'Comptes inscrits', val: d.users.totalUsers, sub: '+' + d.users.newLast7Days + ' ces 7 derniers jours', col: '#38BDF8' },
          { label: 'Abonnés Budgéo Pro', val: d.users.proUsers, sub: d.users.expiringSoonUsers + ' expire(nt) sous 3 jours (J-3)', col: '#C5A14D' },
          { label: 'Offre Gratuite', val: d.users.freeUsers, sub: 'Comptes découverte', col: '#94A3B8' },
          { label: 'Encaissé SasPay', val: Math.round(d.payments.saspayRevenueXof).toLocaleString('fr-FR') + ' XOF', sub: d.payments.saspayPaidCount + ' paiement(s) validé(s)', col: '#10B981' },
          { label: 'Groupes actifs', val: d.groups.activeGroups, sub: d.groups.activeFamilleGroups + ' Fam. • ' + d.groups.activeCommunauteGroups + ' Comm. • ' + (d.groups.activeEntrepriseGroups || 0) + ' Ent.', col: '#A78BFA' }
        ].map(k => '<div class="kpi"><div class="kpi-label">' + k.label + '</div><div class="kpi-val" style="color:' + k.col + '">' + k.val + '</div><div class="kpi-sub">' + k.sub + '</div></div>').join('');
      } catch (e) { showToast(e.message, true); }
    }

    function debouncedLoadUsers() {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadUsers, 250);
    }

    async function loadUsers() {
      const search = document.getElementById('userSearch').value.trim();
      const filter = document.getElementById('userFilter').value;
      try {
        const d = await api('/users?search=' + encodeURIComponent(search) + '&filter=' + encodeURIComponent(filter));
        const tbody = document.getElementById('usersTbody');
        if (!d.users.length) {
          tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#94A3B8;padding:26px;">Aucun compte trouvé.</td></tr>';
          return;
        }
        tbody.innerHTML = d.users.map(u => {
          const label = u.username ? '@' + u.username : (u.email || 'Sans nom');
          const subEmail = u.username && u.email ? '<div class="muted">' + esc(u.email) + '</div>' : '';
          const tierPill = u.isPro
            ? '<span class="pill pill-pro">👑 ' + esc(fmtPlan(u.subscriptionPlan)) + ' • ' + u.daysRemaining + 'j</span>'
            : '<span class="pill pill-free">🌱 Gratuit</span>';
          const groupTag = u.groupInviteCode ? '<div class="muted" style="margin-top:4px;">Code : <strong>' + esc(u.groupInviteCode) + '</strong></div>' : '';
          const expClass = u.isExpiringSoon ? 'style="color:#FBBF24;font-weight:800;"' : '';
          const passBtnLabel = u.isPro ? '👑 Gérer Pro' : '👑 Activer Pro';
          const passBtnTitle = u.isPro
            ? 'Prolonger le Pass actif, changer de formule ou repasser en Gratuit'
            : 'Activer un Pass Solo, Famille ou Communauté pour ce compte';
          return '<tr>' +
            '<td><strong>' + esc(label) + '</strong>' + subEmail + '<div class="muted">Inscrit le ' + fmtDate(u.createdAt) + '</div></td>' +
            '<td><div>' + esc(u.currency || 'FCFA') + ' • ' + esc(fmtFreq(u.payFrequency)) + '</div><div class="muted">' + esc(fmtTrack(u.trackingMode)) + '</div></td>' +
            '<td>' + tierPill + groupTag + '</td>' +
            '<td ' + expClass + '>' + fmtDate(u.subscriptionExpiresAt) + '</td>' +
            '<td>' + (u.expensesCount || 0) + ' dép.</td>' +
            '<td class="actions-cell">' +
              '<button class="btn-royal btn-sm" title="Réinitialiser ou générer un mot de passe temporaire" data-action="pwd" data-id="' + esc(u.id) + '" data-label="' + esc(label) + '">🔑 Réinit. MDP</button>' +
              '<button class="btn-green btn-sm" title="' + esc(passBtnTitle) + '" data-action="pass" data-id="' + esc(u.id) + '" data-label="' + esc(label) + '">' + passBtnLabel + '</button>' +
              '<button class="btn-danger btn-sm" title="Supprimer définitivement ce compte et ses données" data-action="del" data-id="' + esc(u.id) + '" data-label="' + esc(label) + '">🗑️ Suppr.</button>' +
            '</td>' +
          '</tr>';
        }).join('');
      } catch (e) { showToast(e.message, true); }
    }

    document.getElementById('usersTbody').addEventListener('click', function(e) {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      const id = btn.dataset.id;
      const label = btn.dataset.label;
      if (action === 'pwd') openPwdModal(id, label);
      else if (action === 'pass') openPassModal(id, label);
      else if (action === 'del') deleteUser(id, label);
    });

    async function loadPayments() {
      try {
        const d = await api('/payments');
        const tbody = document.getElementById('paymentsTbody');
        if (!d.payments.length) {
          tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#94A3B8;padding:26px;">Aucun paiement enregistré.</td></tr>';
          return;
        }
        tbody.innerHTML = d.payments.map(p => {
          const stClass = p.status === 'ACTIVE' ? 'pill-ok' : (p.status === 'PENDING' ? 'pill-warn' : 'pill-err');
          const userLabel = p.username ? '@' + p.username : (p.email || '—');
          return '<tr>' +
            '<td>' + fmtDate(p.createdAt) + '</td>' +
            '<td><strong>' + esc(userLabel) + '</strong></td>' +
            '<td>' + esc(fmtPlan(p.planCode)) + '</td>' +
            '<td><strong>' + Math.round(Number(p.amount || 0)).toLocaleString('fr-FR') + ' ' + esc(p.currency) + '</strong></td>' +
            '<td>' + esc(fmtProvider(p.provider)) + '</td>' +
            '<td><span class="pill ' + stClass + '">' + esc(fmtStatus(p.status)) + '</span></td>' +
            '<td>' + fmtDate(p.expiresAt) + '</td>' +
          '</tr>';
        }).join('');
      } catch (e) { showToast(e.message, true); }
    }

    async function loadGroups() {
      try {
        const d = await api('/groups');
        const tbody = document.getElementById('groupsTbody');
        if (!d.groups.length) {
          tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#94A3B8;padding:26px;">Aucun groupe Famille ou Communauté pour le moment.</td></tr>';
          return;
        }
        tbody.innerHTML = d.groups.map(g => {
          const cap = g.memberCount + ' / ' + g.maxMembers;
          return '<tr>' +
            '<td><strong>' + esc(g.name) + '</strong></td>' +
            '<td><span class="pill pill-pro">' + esc(g.category) + '</span></td>' +
            '<td>' + esc(g.ownerName) + '</td>' +
            '<td><strong style="color:#C5A14D;letter-spacing:1px;">' + esc(g.inviteCode) + '</strong></td>' +
            '<td>' + cap + '</td>' +
            '<td>' + fmtDate(g.expiresAt) + '</td>' +
          '</tr>';
        }).join('');
      } catch (e) { showToast(e.message, true); }
    }

    function openPwdModal(id, label) {
      activeUserId = id;
      activeUserLabel = label;
      lastGeneratedPwd = '';
      document.getElementById('pwdModalSub').textContent = 'Réinitialiser le mot de passe du compte ' + label + '. Laissez vide pour générer un code temporaire sécurisé à lui transmettre.';
      document.getElementById('newPwdInput').value = '';
      document.getElementById('pwdResultBox').classList.add('hidden');
      document.getElementById('pwdModal').style.display = 'flex';
    }

    async function confirmResetPassword() {
      const custom = document.getElementById('newPwdInput').value.trim();
      try {
        const res = await api('/users/' + encodeURIComponent(activeUserId) + '/reset-password', {
          method: 'POST',
          body: JSON.stringify({ newPassword: custom || undefined })
        });
        lastGeneratedPwd = res.temporaryPassword;
        document.getElementById('pwdResultCode').textContent = res.temporaryPassword;
        document.getElementById('pwdResultBox').classList.remove('hidden');
        showToast('✅ Nouveau mot de passe défini pour ' + activeUserLabel);
      } catch (e) { showToast(e.message, true); }
    }

    async function copyResetPwd() {
      if (!lastGeneratedPwd) return;
      try {
        await navigator.clipboard.writeText(lastGeneratedPwd);
        showToast('📋 Mot de passe copié : ' + lastGeneratedPwd);
      } catch {
        showToast('Mot de passe : ' + lastGeneratedPwd);
      }
    }

    function openPassModal(id, label) {
      activeUserId = id;
      activeUserLabel = label;
      document.getElementById('passModalSub').textContent = 'Choisissez la formule à attribuer au compte ' + label + ' :';
      document.getElementById('passModal').style.display = 'flex';
    }

    async function confirmGrantPass() {
      const planCode = document.getElementById('grantPlanSelect').value;
      try {
        const res = await api('/users/' + encodeURIComponent(activeUserId) + '/grant-pass', {
          method: 'POST',
          body: JSON.stringify({ planCode })
        });
        closeModal('passModal');
        showToast('✅ ' + res.message);
        refreshAll();
      } catch (e) { showToast(e.message, true); }
    }

    async function deleteUser(id, label) {
      if (!confirm('Supprimer définitivement le compte ' + label + ' et toutes ses données ?')) return;
      try {
        await api('/users/' + encodeURIComponent(id), { method: 'DELETE' });
        showToast('🗑️ Compte ' + label + ' supprimé.');
        refreshAll();
      } catch (e) { showToast(e.message, true); }
    }

    function closeModal(id) {
      document.getElementById(id).style.display = 'none';
    }

    if (adminToken) { enterDashboard(); }
  </script>
</body>
</html>`;
  });
};
