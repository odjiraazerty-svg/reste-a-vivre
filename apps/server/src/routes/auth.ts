import { FastifyPluginAsync } from 'fastify';
import { query } from '../db/pool';
import { computeSubscriptionSnapshot, ensureSubscriptionSchema } from './subscriptions';
import { hashPassword, verifyPassword } from '../utils/password';

let authSchemaEnsured = false;
async function ensureAuthSchema() {
  if (authSchemaEnsured) return;
  try {
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS tracking_mode VARCHAR(20) DEFAULT 'POCKETS'`);
    await ensureSubscriptionSchema();
    authSchemaEnsured = true;
  } catch (err: any) {
    console.warn('[Auth Schema Ensure Warning]', err.message);
  }
}

export const authRoutes: FastifyPluginAsync = async (fastify) => {
  // Enregistrement d'un nouvel utilisateur (Zero-Bank) : support Email ou Pseudo + Mode Poches/Libre
  fastify.post('/register', async (request, reply) => {
    const {
      identifier,
      email,
      username,
      password,
      currency = 'EUR',
      trackingMode = 'POCKETS',
      initialPockets
    } = request.body as any;

    const rawId = (identifier || username || email || '').trim();
    if (!rawId || !password) {
      return reply.status(400).send({ error: 'Un pseudo ou un email ainsi qu\'un mot de passe sont requis' });
    }

    const resolvedTrackingMode = trackingMode === 'FREE' ? 'FREE' : 'POCKETS';

    // Déterminer s'il s'agit d'un email ou d'un pseudo
    const isEmail = rawId.includes('@');
    const finalEmail = isEmail ? rawId.toLowerCase() : (email ? email.toLowerCase() : null);
    const finalUsername = !isEmail ? rawId.toLowerCase() : (username ? username.toLowerCase() : rawId.split('@')[0].toLowerCase());

    try {
      await ensureAuthSchema();
      const passwordHash = hashPassword(password);

      const rows = await query(
        `INSERT INTO users (email, username, password_hash, currency, tracking_mode)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, email, username, currency, weekend_strategy, tracking_mode, subscription_tier, subscription_plan, subscription_expires_at, created_at`,
        [finalEmail, finalUsername, passwordHash, currency, resolvedTrackingMode]
      );

      const user = rows[0];

      // Configuration des 4 poches initiales (personnalisées ou recommandées par défaut)
      const defaultPockets = [
        { name: 'Déjeuner & Repas', icon: '🥗', colorHex: '#10B981', targetPercentage: 0.40, displayOrder: 1, isSystemDefault: false },
        { name: 'Mobilité & Trajets', icon: '🚗', colorHex: '#06B6D4', targetPercentage: 0.20, displayOrder: 2, isSystemDefault: false },
        { name: 'Plaisirs & Cafés', icon: '☕', colorHex: '#8B5CF6', targetPercentage: 0.25, displayOrder: 3, isSystemDefault: false },
        { name: 'Coussin Sécurité', icon: '🛡️', colorHex: '#F59E0B', targetPercentage: 0.15, displayOrder: 4, isSystemDefault: true }
      ];

      const pocketsToInsert = (Array.isArray(initialPockets) && initialPockets.length > 0)
        ? initialPockets
        : defaultPockets;

      for (const p of pocketsToInsert) {
        await query(
          `INSERT INTO pockets (user_id, name, icon, color_hex, target_percentage, display_order, is_system_default)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            user.id,
            p.name,
            p.icon || '📁',
            p.colorHex || '#10B981',
            Number(p.targetPercentage) || 0.25,
            p.displayOrder || 1,
            Boolean(p.isSystemDefault)
          ]
        );
      }

      const token = fastify.jwt.sign({ userId: user.id, username: user.username, email: user.email });

      const sub = computeSubscriptionSnapshot(user);

      return {
        user: {
          ...user,
          weekendStrategy: user.weekend_strategy,
          trackingMode: user.tracking_mode || resolvedTrackingMode,
          subscriptionTier: sub.tier,
          subscriptionPlan: sub.planCode,
          subscriptionExpiresAt: sub.expiresAt
        },
        token
      };
    } catch (err: any) {
      if (err.code === '23505') {
        return reply.status(409).send({ error: 'Cet identifiant (pseudo ou email) est déjà utilisé' });
      }
      return reply.status(500).send({ error: 'Erreur lors de la création du compte', details: err.message });
    }
  });

  // Connexion : par Pseudo OU par Email
  fastify.post('/login', async (request, reply) => {
    const { identifier, email, username, password } = request.body as any;
    const loginIdentifier = (identifier || username || email || '').trim().toLowerCase();

    if (!loginIdentifier || !password) {
      return reply.status(400).send({ error: 'Identifiant et mot de passe requis' });
    }

    try {
      await ensureAuthSchema();
      // Recherche indifférente par pseudo ou par email
      const rows = await query(
        `SELECT id, email, username, password_hash, currency, weekend_strategy, tracking_mode,
                subscription_tier, subscription_plan, subscription_expires_at
         FROM users 
         WHERE LOWER(username) = $1 OR LOWER(email) = $1`,
        [loginIdentifier]
      );

      if (rows.length === 0) {
        return reply.status(401).send({ error: 'Identifiants invalides' });
      }

      const user = rows[0];
      const passwordOk = verifyPassword(password, user.password_hash);
      if (!passwordOk) {
        return reply.status(401).send({ error: 'Mot de passe incorrect' });
      }

      // Migration transparente vers scrypt lors de la connexion si ancien hash
      if (user.password_hash && !user.password_hash.startsWith('scrypt$')) {
        query(`UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`, [
          hashPassword(password),
          user.id
        ]).catch(() => {});
      }

      const token = fastify.jwt.sign({ userId: user.id, username: user.username, email: user.email });
      const sub = computeSubscriptionSnapshot(user);

      return {
        user: {
          id: user.id,
          username: user.username || user.email?.split('@')[0],
          email: user.email,
          currency: user.currency,
          weekendStrategy: user.weekend_strategy,
          trackingMode: user.tracking_mode || 'POCKETS',
          subscriptionTier: sub.tier,
          subscriptionPlan: sub.planCode,
          subscriptionExpiresAt: sub.expiresAt
        },
        token
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur serveur lors de la connexion', details: err.message });
    }
  });

  // Changer le mode de suivi des dépenses (POCKETS ou FREE)
  fastify.put('/tracking-mode', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };
    const { trackingMode } = request.body as any;
    const mode = trackingMode === 'FREE' ? 'FREE' : 'POCKETS';

    try {
      await ensureAuthSchema();
      await query(
        `UPDATE users SET tracking_mode = $1, updated_at = NOW() WHERE id = $2`,
        [mode, userId]
      );
      return { success: true, trackingMode: mode };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur mise à jour mode de suivi', details: err.message });
    }
  });

  // Profil Utilisateur
  fastify.get('/me', {
    onRequest: [fastify.authenticate]
  }, async (request) => {
    await ensureAuthSchema();
    const userPayload = request.user as { userId: string };
    const rows = await query(
      `SELECT id, email, username, currency, weekend_strategy, tracking_mode, safety_cushion_pct,
              subscription_tier, subscription_plan, subscription_expires_at, created_at
       FROM users WHERE id = $1`,
      [userPayload.userId]
    );

    const row = rows[0];
    const sub = row ? computeSubscriptionSnapshot(row) : null;
    return {
      user: row ? {
        ...row,
        subscriptionTier: sub?.tier || 'FREE',
        subscriptionPlan: sub?.planCode || 'FREE',
        subscriptionExpiresAt: sub?.expiresAt || null
      } : null
    };
  });
};
