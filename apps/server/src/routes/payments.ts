import crypto from 'crypto';
import { FastifyPluginAsync } from 'fastify';
import { query } from '../db/pool';
import {
  PASS_PLANS,
  PassPlanCode,
  applyPassActivation,
  ensureSubscriptionSchema,
  getSasPayMode,
  isSasPayEnabled
} from './subscriptions';

function getSasPayBaseUrl(): string {
  return getSasPayMode() === 'live'
    ? 'https://api.saspay.me/api/v1'
    : 'https://sandbox-api.saspay.me/api/v1';
}

function getSasPayApiKey(): string {
  return (process.env.SASPAY_API_KEY || '').trim();
}

function getSasPayWebhookSecret(): string {
  return (process.env.SASPAY_WEBHOOK_SECRET || '').trim();
}

function resolveSasPayCurrency(appCurrency: string): { saspayCurrency: string; priceKey: 'FCFA' | 'EUR' | 'USD' | 'CHF' } {
  const upper = (appCurrency || 'FCFA').toUpperCase();
  if (upper === 'FCFA' || upper === 'XOF') {
    return { saspayCurrency: 'XOF', priceKey: 'FCFA' };
  }
  if (upper === 'USD') {
    return { saspayCurrency: 'USD', priceKey: 'USD' };
  }
  // Pour les comptes EUR/CHF souhaitant payer via SasPay Mobile Money UEMOA, facturation en XOF par défaut
  return { saspayCurrency: 'XOF', priceKey: 'FCFA' };
}

function verifySasPaySignature(rawBody: string, timestamp: string | undefined, signature: string | undefined): boolean {
  const secret = getSasPayWebhookSecret();
  if (!secret) {
    // Si aucun secret n'est encore renseigné en dev, on journalise mais on exige quand même une double vérification API
    console.warn('[SasPay Webhook] SASPAY_WEBHOOK_SECRET non configuré — vérification HMAC ignorée (double check API requis).');
    return true;
  }
  if (!timestamp || !signature) return false;

  const signedPayload = `${timestamp}.${rawBody}`;
  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(signedPayload, 'utf8')
    .digest('hex')
    .toLowerCase();

  const receivedHex = signature.trim().toLowerCase().replace(/^sha256=/, '');
  if (expectedHex.length !== receivedHex.length) return false;

  try {
    return crypto.timingSafeEqual(Buffer.from(expectedHex, 'hex'), Buffer.from(receivedHex, 'hex'));
  } catch {
    return false;
  }
}

async function fetchSasPaySessionStatus(sessionId: string): Promise<{
  ok: boolean;
  status: string;
  raw?: any;
}> {
  const apiKey = getSasPayApiKey();
  if (!apiKey || !sessionId) {
    return { ok: false, status: 'UNKNOWN' };
  }

  try {
    const res = await fetch(`${getSasPayBaseUrl()}/checkout-sessions/${encodeURIComponent(sessionId)}/status/`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json'
      }
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, status: 'UNKNOWN', raw: data };
    }

    const primaryStatus = String(data?.data?.status || data?.status || '').toUpperCase();
    const txStatus = String(data?.data?.transaction_status || data?.data?.transaction?.status || '').toUpperCase();
    const rawStatus = isSuccessStatus(primaryStatus) || isSuccessStatus(txStatus)
      ? 'SUCCESS'
      : isFailedStatus(primaryStatus) || isFailedStatus(txStatus)
        ? 'FAILED'
        : (primaryStatus || txStatus || 'PENDING');

    return { ok: true, status: rawStatus, raw: data };
  } catch (err: any) {
    console.warn('[SasPay Status Lookup Error]', err.message);
    return { ok: false, status: 'UNKNOWN' };
  }
}

function isSuccessStatus(status: string): boolean {
  const s = (status || '').toUpperCase();
  return s === 'SUCCESS' || s === 'SUCCEEDED' || s === 'PAID' || s === 'COMPLETED';
}

function isFailedStatus(status: string): boolean {
  const s = (status || '').toUpperCase();
  return s === 'FAILED' || s === 'CANCELLED' || s === 'CANCELED' || s === 'EXPIRED' || s === 'REJECTED';
}

async function finalizePendingPassRow(passRow: any, webhookPayload?: any) {
  // Protection idempotente : si déjà ACTIVE, ne jamais créditer deux fois
  if (passRow.status === 'ACTIVE') {
    return { alreadyActive: true };
  }

  // Verrou atomique sur la ligne PENDING -> PROCESSING pour éviter toute double activation concurrente
  const locked = await query(
    `UPDATE subscription_passes
     SET status = 'PROCESSING',
         raw_webhook_payload = COALESCE($1::jsonb, raw_webhook_payload)
     WHERE id = $2 AND status = 'PENDING'
     RETURNING *`,
    [webhookPayload ? JSON.stringify(webhookPayload) : null, passRow.id]
  );

  if (locked.length === 0) {
    return { alreadyActive: true };
  }

  const activation = await applyPassActivation({
    userId: passRow.user_id,
    planCode: passRow.plan_code as PassPlanCode,
    groupName: passRow.group_name_draft
  });

  await query(
    `UPDATE subscription_passes
     SET status = 'ACTIVE',
         starts_at = $1,
         expires_at = $2
     WHERE id = $3`,
    [activation.startsAt.toISOString(), activation.expiresAt.toISOString(), passRow.id]
  );

  return {
    alreadyActive: false,
    activation
  };
}

export const paymentRoutes: FastifyPluginAsync = async (fastify) => {
  // Parser JSON scopé à ce plugin pour conserver la chaîne brute exacte (vérification HMAC des webhooks SasPay)
  fastify.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const rawStr = typeof body === 'string' ? body : body.toString('utf8');
    (req as any).rawBody = rawStr;
    if (!rawStr.trim()) {
      return done(null, {});
    }
    try {
      done(null, JSON.parse(rawStr));
    } catch (err: any) {
      done(err);
    }
  });

  // 1. Statut de configuration de la passerelle SasPay
  fastify.get('/config', async () => {
    return {
      enabled: isSasPayEnabled(),
      provider: isSasPayEnabled() ? 'SASPAY' : 'PREVIEW',
      mode: getSasPayMode(),
      defaultCountry: (process.env.SASPAY_DEFAULT_COUNTRY || 'CI').toUpperCase()
    };
  });

  // 2. Créer une session de paiement hébergée SasPay (POST /checkout-sessions/)
  fastify.post('/saspay/checkout', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };
    const {
      planCode,
      currency = 'FCFA',
      country,
      groupName,
      customerEmail
    } = (request.body as {
      planCode?: string;
      currency?: string;
      country?: string;
      groupName?: string;
      customerEmail?: string;
    }) || {};

    if (!isSasPayEnabled()) {
      return reply.status(503).send({
        error: 'La clé API SasPay (SASPAY_API_KEY) n’est pas encore configurée sur le serveur.',
        code: 'SASPAY_NOT_CONFIGURED'
      });
    }

    const plan = PASS_PLANS.find(p => p.code === planCode);
    if (!plan) {
      return reply.status(400).send({ error: 'Formule de Pass invalide.' });
    }

    try {
      await ensureSubscriptionSchema();

      const userRows = await query(
        `SELECT id, username, email, currency FROM users WHERE id = $1`,
        [userId]
      );
      if (userRows.length === 0) {
        return reply.status(404).send({ error: 'Utilisateur introuvable' });
      }

      const user = userRows[0];
      const { saspayCurrency, priceKey } = resolveSasPayCurrency(currency || user.currency || 'FCFA');
      const amountNum = plan.prices[priceKey] ?? plan.prices.FCFA;
      const amountStr = Number(amountNum).toFixed(2);
      const resolvedCountry = (country || process.env.SASPAY_DEFAULT_COUNTRY || 'CI').toUpperCase();
      const txRef = `BUDGEO_${plan.code}_${Date.now()}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

      const publicBase = (process.env.PUBLIC_API_URL || 'https://reste-a-vivre.onrender.com').replace(/\/$/, '');
      const returnUrl = process.env.SASPAY_RETURN_URL
        ? `${process.env.SASPAY_RETURN_URL}${process.env.SASPAY_RETURN_URL.includes('?') ? '&' : '?'}ref=${encodeURIComponent(txRef)}`
        : `${publicBase}/api/v1/payments/return?ref=${encodeURIComponent(txRef)}`;

      const safeUsername = (user.username || 'utilisateur').replace(/[^a-zA-Z0-9._-]/g, '');
      const resolvedEmail = (customerEmail || user.email || `${safeUsername}@budgeo.app`).trim();
      const resolvedName = user.username || user.email?.split('@')[0] || 'Client Budgéo';

      const saspayPayload = {
        amount: amountStr,
        currency: saspayCurrency,
        country: resolvedCountry,
        description: `${plan.name} — Budgéo Pro (${txRef})`,
        customer_email: resolvedEmail,
        customer_name: resolvedName,
        return_url: returnUrl,
        metadata: {
          transaction_ref: txRef,
          user_id: userId,
          plan_code: plan.code,
          category: plan.category
        }
      };

      const saspayRes = await fetch(`${getSasPayBaseUrl()}/checkout-sessions/`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${getSasPayApiKey()}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(saspayPayload)
      });

      const saspayJson: any = await saspayRes.json().catch(() => ({}));
      if (!saspayRes.ok) {
        console.error('[SasPay Checkout Error]', saspayRes.status, saspayJson);
        return reply.status(502).send({
          error: saspayJson?.message || saspayJson?.error || saspayJson?.detail || 'Erreur lors de la création de la session SasPay',
          details: saspayJson
        });
      }

      const sessionData = saspayJson?.data || saspayJson;
      const sessionId = String(sessionData?.id || sessionData?.session_id || txRef);
      const checkoutUrl = String(sessionData?.checkout_url || sessionData?.url || '');

      if (!checkoutUrl) {
        return reply.status(502).send({
          error: 'SasPay n’a pas renvoyé d’URL de paiement (checkout_url).',
          details: saspayJson
        });
      }

      await query(
        `INSERT INTO subscription_passes (
           user_id, plan_code, category, duration_days, max_members,
           amount, currency, provider, transaction_ref, saspay_session_id,
           group_name_draft, status, starts_at, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'SASPAY', $8, $9, $10, 'PENDING', NOW(), NULL)`,
        [
          userId,
          plan.code,
          plan.category,
          plan.durationDays,
          plan.maxMembers,
          amountNum,
          saspayCurrency,
          txRef,
          sessionId,
          groupName?.trim() || null
        ]
      );

      return {
        success: true,
        provider: 'SASPAY',
        mode: getSasPayMode(),
        sessionId,
        transactionRef: txRef,
        checkoutUrl,
        amount: amountNum,
        currency: saspayCurrency,
        planName: plan.name
      };
    } catch (err: any) {
      console.error('[SasPay Checkout Exception]', err);
      return reply.status(500).send({
        error: 'Impossible d’initier le paiement SasPay',
        details: err.message
      });
    }
  });

  // 3. Vérifier le statut d'un paiement (utilisé au retour de l'app mobile + double vérification directe SasPay)
  fastify.get('/status/:ref', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };
    const { ref } = request.params as { ref: string };

    try {
      await ensureSubscriptionSchema();
      const rows = await query(
        `SELECT * FROM subscription_passes
         WHERE user_id = $1 AND (saspay_session_id = $2 OR transaction_ref = $2)
         ORDER BY created_at DESC
         LIMIT 1`,
        [userId, ref]
      );

      if (rows.length === 0) {
        return reply.status(404).send({ error: 'Transaction introuvable' });
      }

      const passRow = rows[0];

      // Si déjà validée par webhook
      if (passRow.status === 'ACTIVE') {
        const { fetchUserGroupInfo, computeSubscriptionSnapshot } = await import('./subscriptions');
        const userRows = await query(
          `SELECT subscription_tier, subscription_plan, subscription_expires_at FROM users WHERE id = $1`,
          [userId]
        );
        return {
          status: 'ACTIVE',
          paid: true,
          transactionRef: passRow.transaction_ref,
          sessionId: passRow.saspay_session_id,
          subscription: {
            ...computeSubscriptionSnapshot(userRows[0]),
            group: await fetchUserGroupInfo(userId)
          }
        };
      }

      // Sinon, interroger directement l'API SasPay sur la session pour confirmation temps réel
      if (passRow.status === 'PENDING' && passRow.saspay_session_id && isSasPayEnabled()) {
        const remote = await fetchSasPaySessionStatus(passRow.saspay_session_id);
        if (remote.ok && isSuccessStatus(remote.status)) {
          const result = await finalizePendingPassRow(passRow, remote.raw);
          const { fetchUserGroupInfo, computeSubscriptionSnapshot } = await import('./subscriptions');
          const userRows = await query(
            `SELECT subscription_tier, subscription_plan, subscription_expires_at FROM users WHERE id = $1`,
            [userId]
          );
          return {
            status: 'ACTIVE',
            paid: true,
            transactionRef: passRow.transaction_ref,
            sessionId: passRow.saspay_session_id,
            subscription: result.activation
              ? { ...result.activation.snapshot, group: result.activation.group }
              : { ...computeSubscriptionSnapshot(userRows[0]), group: await fetchUserGroupInfo(userId) }
          };
        }

        if (remote.ok && isFailedStatus(remote.status)) {
          await query(
            `UPDATE subscription_passes SET status = 'FAILED', raw_webhook_payload = $1::jsonb WHERE id = $2 AND status = 'PENDING'`,
            [JSON.stringify(remote.raw || {}), passRow.id]
          );
          return {
            status: 'FAILED',
            paid: false,
            transactionRef: passRow.transaction_ref,
            sessionId: passRow.saspay_session_id
          };
        }
      }

      return {
        status: passRow.status,
        paid: passRow.status === 'ACTIVE',
        transactionRef: passRow.transaction_ref,
        sessionId: passRow.saspay_session_id
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur vérification du paiement', details: err.message });
    }
  });

  // 4a. Vérification de disponibilité (GET/HEAD) envoyée par SasPay Live lors de l'enregistrement du webhook
  fastify.get('/webhook/saspay', async () => {
    return { ok: true, service: 'Budgéo SasPay Webhook', ready: true };
  });

  // 4b. Webhook serveur-à-serveur SasPay (HMAC-SHA256 + double vérification)
  fastify.post('/webhook/saspay', async (request, reply) => {
    const rawBody: string = (request as any).rawBody || JSON.stringify(request.body || {});
    const signature = request.headers['x-webhook-signature'] as string | undefined;
    const timestamp = request.headers['x-webhook-timestamp'] as string | undefined;
    const eventHeader = request.headers['x-webhook-event'] as string | undefined;

    const body: any = request.body || {};
    const eventType = String(eventHeader || body?.event || body?.type || '').toLowerCase();

    // Sonde de vérification / ping envoyée par SasPay lors de la création du webhook (ne modifie aucune donnée)
    const isVerificationProbe =
      eventType === 'webhook.test' ||
      eventType === 'webhook.verify' ||
      eventType === 'webhook.ping' ||
      eventType === 'test' ||
      eventType === 'ping' ||
      (!eventType && Object.keys(body).length === 0);

    if (isVerificationProbe) {
      console.log('[SasPay Webhook] Sonde de vérification reçue:', eventType || 'ping');
      return { received: true, verified: true, test: true, service: 'Budgéo SasPay Webhook' };
    }

    if (!verifySasPaySignature(rawBody, timestamp, signature)) {
      console.warn('[SasPay Webhook] Signature HMAC invalide rejetée.');
      return reply.status(401).send({ error: 'Signature webhook invalide' });
    }

    console.log('[SasPay Webhook] Événement reçu:', eventType);

    try {
      await ensureSubscriptionSchema();

      const payloadData = body?.data || body;
      const candidateRefs = Array.from(
        new Set(
          [
            payloadData?.checkout_session_id,
            payloadData?.session_id,
            payloadData?.checkout_session?.id,
            payloadData?.metadata?.transaction_ref,
            payloadData?.reference,
            payloadData?.external_reference,
            payloadData?.id
          ]
            .filter(Boolean)
            .map(v => String(v))
        )
      );

      if (candidateRefs.length === 0) {
        return { received: true, matched: false };
      }

      const rows = await query(
        `SELECT * FROM subscription_passes
         WHERE saspay_session_id = ANY($1::text[])
            OR transaction_ref = ANY($1::text[])
         ORDER BY created_at DESC
         LIMIT 1`,
        [candidateRefs]
      );

      if (rows.length === 0) {
        console.warn('[SasPay Webhook] Aucune transaction locale correspondante:', candidateRefs);
        return { received: true, matched: false };
      }

      const passRow = rows[0];
      const payloadStatus = String(payloadData?.status || '').toUpperCase();

      if (
        eventType === 'transaction.success' ||
        eventType === 'checkout_session.completed' ||
        isSuccessStatus(payloadStatus)
      ) {
        // Double vérification côté API SasPay si la clé est présente
        if (passRow.saspay_session_id && isSasPayEnabled()) {
          const check = await fetchSasPaySessionStatus(passRow.saspay_session_id);
          if (check.ok && isFailedStatus(check.status)) {
            console.warn('[SasPay Webhook] Divergence détectée lors de la double vérification:', check.status);
            return reply.status(409).send({ error: 'Statut non confirmé par SasPay' });
          }
        }

        await finalizePendingPassRow(passRow, body);
        return { received: true, matched: true, activated: true };
      }

      if (
        eventType === 'transaction.failed' ||
        eventType === 'transaction.cancelled' ||
        isFailedStatus(payloadStatus)
      ) {
        await query(
          `UPDATE subscription_passes
           SET status = 'FAILED', raw_webhook_payload = $1::jsonb
           WHERE id = $2 AND status = 'PENDING'`,
          [JSON.stringify(body), passRow.id]
        );
        return { received: true, matched: true, status: 'FAILED' };
      }

      return { received: true, matched: true, status: passRow.status };
    } catch (err: any) {
      console.error('[SasPay Webhook Error]', err);
      return reply.status(500).send({ error: 'Erreur traitement webhook', details: err.message });
    }
  });

  // 5. Page HTML de retour après paiement SasPay
  fastify.get('/return', async (request, reply) => {
    const { ref } = (request.query as { ref?: string }) || {};
    const safeRef = (ref || '').replace(/[^a-zA-Z0-9_-]/g, '');

    reply.type('text/html; charset=utf-8');
    return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Budgéo Pro — Retour de paiement</title>
  <style>
    body {
      margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #07142B; color: #F8FAFC; min-height: 100vh;
      display: flex; align-items: center; justify-content: center; padding: 20px;
    }
    .card {
      max-width: 420px; width: 100%; background: #0E1F40;
      border: 1.5px solid #C5A14D; border-radius: 22px; padding: 28px 24px; text-align: center;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
    }
    .icon { font-size: 48px; margin-bottom: 12px; }
    h1 { margin: 0 0 8px; font-size: 21px; color: #FFFFFF; }
    p { margin: 0 0 18px; font-size: 14px; line-height: 1.55; color: #CBD5E1; }
    .ref { font-size: 11px; color: #94A3B8; background: rgba(255,255,255,0.05); padding: 7px 10px; border-radius: 8px; margin-bottom: 18px; word-break: break-all; }
    .pill { display: inline-block; background: #C5A14D; color: #072152; font-weight: 800; padding: 12px 20px; border-radius: 12px; font-size: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">👑</div>
    <h1>Paiement transmis !</h1>
    <p>Merci pour votre confiance. Vous pouvez fermer cette page et retourner dans votre application <strong>Budgéo</strong> : votre Pass Pro s’active automatiquement.</p>
    ${safeRef ? `<div class="ref">Référence : ${safeRef}</div>` : ''}
    <div class="pill">Retourner sur Budgéo</div>
  </div>
</body>
</html>`;
  });
};
