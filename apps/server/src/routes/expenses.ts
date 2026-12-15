import { FastifyPluginAsync } from 'fastify';
import { query } from '../db/pool';

let expenseSchemaEnsured = false;
async function ensureFreeExpenseSchema() {
  if (expenseSchemaEnsured) return;
  try {
    await query(`ALTER TABLE expenses ALTER COLUMN pocket_id DROP NOT NULL`);
    expenseSchemaEnsured = true;
  } catch (err: any) {
    console.warn('[Expenses Schema Ensure Warning]', err.message);
  }
}

export const expenseRoutes: FastifyPluginAsync = async (fastify) => {
  // Enregistrer une dépense unique (« 2-Taps » par poche OU saisie libre par libellé)
  fastify.post('/', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };
    const { pocketId, pocketKey, amount, label = '', clientSyncId, expenseDate } = request.body as any;

    const targetPocketRef = pocketId || pocketKey;
    const isFreeExpense = !targetPocketRef || String(targetPocketRef).toUpperCase() === 'FREE';
    if (!amount || amount <= 0) {
      return reply.status(400).send({ error: 'Montant (> 0) requis' });
    }

    try {
      await ensureFreeExpenseSchema();

      let activePocket: { id: string | null; name: string; icon: string };

      if (isFreeExpense) {
        activePocket = { id: null, name: 'Libre', icon: '🧾' };
      } else {
        // Trouver la poche correspondante et ses snapshots
        let pocketRows = await query(
          `SELECT id, name, icon FROM pockets WHERE user_id = $1 AND (id::text = $2 OR name ILIKE $2) AND is_archived = FALSE LIMIT 1`,
          [userId, targetPocketRef]
        );

        // Si non trouvée, prendre la première poche active
        if (pocketRows.length === 0) {
          pocketRows = await query(
            `SELECT id, name, icon FROM pockets WHERE user_id = $1 AND is_archived = FALSE ORDER BY display_order ASC LIMIT 1`,
            [userId]
          );
        }

        if (pocketRows.length === 0) {
          activePocket = { id: null, name: 'Libre', icon: '🧾' };
        } else {
          activePocket = pocketRows[0];
        }
      }

      // Trouver le cycle actif
      const cycleRows = await query(
        `SELECT id FROM cycles WHERE user_id = $1 AND is_active = TRUE ORDER BY created_at DESC LIMIT 1`,
        [userId]
      );

      if (cycleRows.length === 0) {
        return reply.status(400).send({ error: 'Aucun cycle actif pour rattacher cette dépense' });
      }

      const cycleId = cycleRows[0].id;
      const date = expenseDate || new Date().toISOString().split('T')[0];

      const rows = await query(
        `INSERT INTO expenses (user_id, cycle_id, pocket_id, amount, expense_date, label, pocket_name_snapshot, pocket_icon_snapshot, client_sync_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (client_sync_id) DO NOTHING
         RETURNING *`,
        [userId, cycleId, activePocket.id, amount, date, label || (isFreeExpense ? 'Dépense libre' : ''), activePocket.name, activePocket.icon, clientSyncId || null]
      );

      return {
        success: true,
        expense: rows[0] || { message: 'Déjà synchronisé (idempotence)' }
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur lors de l\'enregistrement', details: err.message });
    }
  });

  // SYNCHRONISATION OFFLINE-FIRST PAR LOT (BATCH SYNC)
  // Reçoit une liste de dépenses enregistrées hors-ligne sur le smartphone
  fastify.post('/batch-sync', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };
    const { expenses } = request.body as { expenses: any[] };

    if (!Array.isArray(expenses) || expenses.length === 0) {
      return { syncedCount: 0, message: 'Aucune transaction à synchroniser' };
    }

    try {
      await ensureFreeExpenseSchema();
      const cycleRows = await query(
        `SELECT id FROM cycles WHERE user_id = $1 AND is_active = TRUE ORDER BY created_at DESC LIMIT 1`,
        [userId]
      );
      const cycleId = cycleRows[0]?.id;
      if (!cycleId) {
        return reply.status(400).send({ error: 'Aucun cycle actif pour ce compte' });
      }

      // Charger les poches actives de l'utilisateur pour résolution rapide
      const userPockets = await query(
        `SELECT id, name, icon FROM pockets WHERE user_id = $1 AND is_archived = FALSE ORDER BY display_order ASC`,
        [userId]
      );

      const defaultPocket = userPockets[0];
      let insertedCount = 0;

      for (const item of expenses) {
        const pocketRef = item.pocketId || item.pocketKey;
        const isFreeItem = !pocketRef || String(pocketRef).toUpperCase() === 'FREE';

        let matched: { id: string | null; name: string; icon: string };
        if (isFreeItem) {
          matched = { id: null, name: 'Libre', icon: '🧾' };
        } else {
          const found = userPockets.find(
            p => p.id === pocketRef || p.name.toUpperCase().includes(String(pocketRef).toUpperCase())
          ) || defaultPocket;
          matched = found || { id: null, name: 'Libre', icon: '🧾' };
        }

        const res = await query(
          `INSERT INTO expenses (user_id, cycle_id, pocket_id, amount, expense_date, label, pocket_name_snapshot, pocket_icon_snapshot, client_sync_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (client_sync_id) DO NOTHING
           RETURNING id`,
          [
            userId,
            cycleId,
            matched.id,
            item.amount,
            item.date || item.expenseDate || new Date().toISOString().split('T')[0],
            item.label || (isFreeItem ? 'Dépense libre' : ''),
            matched.name,
            matched.icon,
            item.clientSyncId
          ]
        );

        if (res.length > 0) {
          insertedCount++;
        }
      }

      return {
        success: true,
        receivedCount: expenses.length,
        insertedCount,
        syncedAt: new Date().toISOString()
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur lors de la synchronisation par lot', details: err.message });
    }
  });

  // Historique des dépenses du cycle
  fastify.get('/', {
    onRequest: [fastify.authenticate]
  }, async (request) => {
    const { userId } = request.user as { userId: string };

    const rows = await query(
      `SELECT e.id, e.cycle_id AS "cycleId", e.pocket_id AS "pocketId", e.pocket_name_snapshot AS "pocketName", 
              e.pocket_icon_snapshot AS "pocketIcon", e.amount, TO_CHAR(e.expense_date, 'YYYY-MM-DD') AS "expenseDate", 
              e.label, e.client_sync_id AS "clientSyncId", e.created_at AS "createdAt"
       FROM expenses e
       WHERE e.user_id = $1
       ORDER BY e.expense_date DESC, e.created_at DESC
       LIMIT 200`,
      [userId]
    );

    return { expenses: rows };
  });

  // Corriger / Modifier une dépense existante
  fastify.put('/:id', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };
    const { id } = request.params as { id: string };
    const { amount, pocketId, label, expenseDate, clientSyncId } = request.body as any;

    try {
      const updates: string[] = [];
      const values: any[] = [];
      let idx = 1;

      if (amount !== undefined) {
        updates.push(`amount = $${idx++}`);
        values.push(amount);
      }

      if (label !== undefined) {
        updates.push(`label = $${idx++}`);
        values.push(label);
      }

      if (expenseDate !== undefined) {
        updates.push(`expense_date = $${idx++}`);
        values.push(expenseDate);
      }

      if (pocketId !== undefined) {
        if (!pocketId || String(pocketId).toUpperCase() === 'FREE') {
          updates.push(`pocket_id = NULL`);
          updates.push(`pocket_name_snapshot = $${idx++}`);
          values.push('Libre');
          updates.push(`pocket_icon_snapshot = $${idx++}`);
          values.push('🧾');
        } else {
          const pRows = await query(`SELECT name, icon FROM pockets WHERE id = $1 AND user_id = $2`, [pocketId, userId]);
          if (pRows.length > 0) {
            updates.push(`pocket_id = $${idx++}`);
            values.push(pocketId);
            updates.push(`pocket_name_snapshot = $${idx++}`);
            values.push(pRows[0].name);
            updates.push(`pocket_icon_snapshot = $${idx++}`);
            values.push(pRows[0].icon);
          }
        }
      }

      if (updates.length === 0) {
        return reply.status(400).send({ error: 'Aucun champ à modifier' });
      }

      const idParam = idx++;
      const syncIdParam = idx++;
      const userParam = idx++;
      values.push(id, clientSyncId || null, userId);

      const rows = await query(
        `UPDATE expenses
         SET ${updates.join(', ')}
         WHERE (
           id::text = $${idParam}
           OR client_sync_id = $${idParam}
           OR ($${syncIdParam}::text IS NOT NULL AND (id::text = $${syncIdParam} OR client_sync_id = $${syncIdParam}))
         )
         AND user_id = $${userParam}
         RETURNING *`,
        values
      );

      return { success: true, expense: rows[0] };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur lors de la modification', details: err.message });
    }
  });

  // Supprimer une dépense (matching par id serveur OU client_sync_id)
  fastify.delete('/:id', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };
    const { id } = request.params as { id: string };
    const { clientSyncId } = (request.query as { clientSyncId?: string }) || {};

    try {
      const deleted = await query(
        `DELETE FROM expenses
         WHERE (
           id::text = $1
           OR client_sync_id = $1
           OR ($2::text IS NOT NULL AND (id::text = $2 OR client_sync_id = $2))
         )
         AND user_id = $3
         RETURNING id, client_sync_id`,
        [id, clientSyncId || null, userId]
      );
      return { success: true, deletedCount: deleted.length, message: 'Dépense supprimée' };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur lors de la suppression', details: err.message });
    }
  });
};
