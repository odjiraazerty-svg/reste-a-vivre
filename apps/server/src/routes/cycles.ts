import { FastifyPluginAsync } from 'fastify';
import { query } from '../db/pool';
import { RavFormulas, RavPockets, PayFrequency } from '@rav/engine';

let schemaEnsured = false;

async function ensurePayScheduleSchema() {
  if (schemaEnsured) return;
  try {
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS pay_frequency VARCHAR(20) DEFAULT 'MONTHLY'`);
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS pay_day_of_month INT DEFAULT 28`);
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS pay_day_of_week INT DEFAULT 5`);
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS pay_anchor_date DATE`);
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS working_days_per_month INT DEFAULT 26`);
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS enable_daily_rollover BOOLEAN DEFAULT TRUE`);
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS tracking_mode VARCHAR(20) DEFAULT 'POCKETS'`);
    await query(`ALTER TABLE cycles ADD COLUMN IF NOT EXISTS pay_frequency VARCHAR(20) DEFAULT 'MONTHLY'`);
    await query(`
      CREATE TABLE IF NOT EXISTS daily_incomes (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        income_date DATE NOT NULL DEFAULT CURRENT_DATE,
        amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
        note VARCHAR(255) DEFAULT '',
        client_sync_id UUID UNIQUE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await query(`ALTER TABLE daily_incomes DROP CONSTRAINT IF EXISTS daily_incomes_user_id_income_date_key`);
    await query(`ALTER TABLE daily_incomes ADD COLUMN IF NOT EXISTS client_sync_id UUID UNIQUE`);
    await query(`ALTER TABLE daily_incomes ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW()`);
    await query(`CREATE INDEX IF NOT EXISTS idx_daily_incomes_user_date ON daily_incomes(user_id, income_date)`);
    schemaEnsured = true;
  } catch (err: any) {
    console.warn('[Cycles Schema Ensure Warning]', err.message);
  }
}

function toYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const cycleRoutes: FastifyPluginAsync = async (fastify) => {
  // Récupérer le cycle actif avec calcul en temps réel du RAVq (et renouvellement automatique si cycle expiré)
  fastify.get('/current', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };

    try {
      await ensurePayScheduleSchema();

      // 1. Cycle actif
      let cycleRows = await query(
        `SELECT * FROM cycles WHERE user_id = $1 AND is_active = TRUE ORDER BY created_at DESC LIMIT 1`,
        [userId]
      );

      if (cycleRows.length === 0) {
        return reply.status(404).send({ error: 'Aucun cycle actif trouvé. Veuillez calibrer vos flux.' });
      }

      let cycle = cycleRows[0];

      // 2. Profil utilisateur (stratégie week-end, devise, fréquence de paie)
      const userRows = await query(
        `SELECT currency, weekend_strategy, pay_frequency, pay_day_of_month, pay_day_of_week,
                TO_CHAR(pay_anchor_date, 'YYYY-MM-DD') AS pay_anchor_date,
                working_days_per_month, enable_daily_rollover, tracking_mode
         FROM users WHERE id = $1`,
        [userId]
      );
      const user = userRows[0] || {
        currency: 'EUR',
        weekend_strategy: 'DYNAMIC_WEIGHT',
        pay_frequency: 'MONTHLY',
        pay_day_of_month: 28,
        pay_day_of_week: 5,
        pay_anchor_date: null,
        working_days_per_month: 26,
        enable_daily_rollover: true
      };

      const startDateObj = new Date(cycle.start_date);
      const inferredPayDay = user.pay_day_of_month || (!isNaN(startDateObj.getTime()) ? startDateObj.getUTCDate() : 28);
      const payFrequency = (user.pay_frequency || cycle.pay_frequency || 'MONTHLY') as PayFrequency;
      const workingDaysPerMonth = Number(user.working_days_per_month) || 26;
      const enableDailyRollover = user.enable_daily_rollover !== false;

      // 3. Métriques du cycle selon la fréquence configurée
      const now = new Date();
      const todayIso = toYmd(now);
      const metrics = RavFormulas.computeCycleMetricsForSchedule(
        {
          payFrequency,
          payDayOfMonth: inferredPayDay,
          payDayOfWeek: user.pay_day_of_week ?? 5,
          payAnchorDate: user.pay_anchor_date || undefined,
          workingDaysPerMonth
        },
        now
      );

      const expectedStartIso = toYmd(metrics.cycleStartDate);
      const expectedEndIso = toYmd(metrics.cycleEndDate);
      const storedEndIso = new Date(cycle.end_date).toISOString().split('T')[0];

      // Renouvellement automatique transparent lorsque le cycle précédent est expiré
      if (storedEndIso < todayIso) {
        const budgetCalc = RavFormulas.calculateCycleBudget({
          incomePerPay: Number(cycle.declared_net_income),
          monthlyFixedCharges: Number(cycle.total_fixed_charges),
          monthlySanctuarySavings: Number(cycle.sanctuary_savings),
          payFrequency,
          workingDaysPerMonth
        });

        await query(`UPDATE cycles SET is_active = FALSE WHERE user_id = $1`, [userId]);
        const renewed = await query(
          `INSERT INTO cycles (user_id, start_date, end_date, declared_net_income, sanctuary_savings, total_fixed_charges, initial_rav_m, pay_frequency, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE)
           RETURNING *`,
          [
            userId,
            expectedStartIso,
            expectedEndIso,
            Number(cycle.declared_net_income),
            Number(cycle.sanctuary_savings),
            Number(cycle.total_fixed_charges),
            budgetCalc.cycleBudget,
            payFrequency
          ]
        );
        if (renewed.length > 0) {
          cycle = renewed[0];
        }
      }

      // 4. Cumul des dépenses sur la fenêtre de dates du cycle actif
      const cycleStartIso = expectedStartIso;
      const cycleEndIso = expectedEndIso;
      const expenseSumRows = await query(
        `SELECT COALESCE(SUM(amount), 0) AS total_spent
         FROM expenses
         WHERE user_id = $1
           AND (cycle_id = $2 OR (expense_date >= $3 AND expense_date <= $4))`,
        [userId, cycle.id, cycleStartIso, cycleEndIso]
      );
      const totalSpent = Number(expenseSumRows[0].total_spent);

      // 5. Dépenses d'aujourd'hui
      const todayExpenseRows = await query(
        `SELECT pocket_id, COALESCE(SUM(amount), 0) AS amount
         FROM expenses
         WHERE user_id = $1 AND expense_date = CURRENT_DATE
         GROUP BY pocket_id`,
        [userId]
      );

      const spentTodayByPocket: Record<string, number> = {};
      let spentToday = 0;
      for (const row of todayExpenseRows) {
        const amt = Number(row.amount);
        spentTodayByPocket[row.pocket_id] = amt;
        spentToday += amt;
      }

      const budgetBreakdown = RavFormulas.calculateCycleBudget({
        incomePerPay: Number(cycle.declared_net_income),
        monthlyFixedCharges: Number(cycle.total_fixed_charges),
        monthlySanctuarySavings: Number(cycle.sanctuary_savings),
        payFrequency,
        workingDaysPerMonth
      });

      const isWeekend = [0, 6].includes(now.getDay());
      let dailyRav = 0;
      let dailyIncomes: any[] = [];
      let rolloverAmount = 0;

      if (payFrequency === 'DAILY') {
        const monthStartIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
        const [incRows, monthExpRows] = await Promise.all([
          query(
            `SELECT id, TO_CHAR(income_date, 'YYYY-MM-DD') AS date, amount, note,
                    client_sync_id AS "clientSyncId", created_at AS "createdAt", updated_at AS "updatedAt"
             FROM daily_incomes
             WHERE user_id = $1 AND income_date >= $2
             ORDER BY income_date DESC, created_at DESC`,
            [userId, monthStartIso]
          ),
          query(
            `SELECT TO_CHAR(expense_date, 'YYYY-MM-DD') AS date, COALESCE(SUM(amount), 0) AS total
             FROM expenses
             WHERE user_id = $1 AND expense_date >= $2
             GROUP BY expense_date`,
            [userId, monthStartIso]
          )
        ]);

        dailyIncomes = incRows.map(r => ({
          id: r.id,
          date: r.date,
          amount: Number(r.amount),
          note: r.note || '',
          clientSyncId: r.clientSyncId || r.id,
          createdAt: r.createdAt || r.updatedAt,
          updatedAt: r.updatedAt
        }));

        const dailyIncomesByDate: Record<string, number> = {};
        for (const r of dailyIncomes) {
          dailyIncomesByDate[r.date] = (dailyIncomesByDate[r.date] || 0) + r.amount;
        }
        const expensesByDate: Record<string, number> = {};
        for (const r of monthExpRows) {
          expensesByDate[r.date] = Number(r.total);
        }

        const dailyCalc = RavFormulas.calculateDailyModeBudget({
          monthlyFixedCharges: Number(cycle.total_fixed_charges),
          monthlySanctuarySavings: Number(cycle.sanctuary_savings),
          workingDaysPerMonth,
          enableRollover: enableDailyRollover,
          rolloverStartDate: user.pay_anchor_date || cycleStartIso,
          dailyIncomesByDate,
          expensesByDate,
          referenceDate: now
        });

        dailyRav = dailyCalc.totalAvailableToday;
        rolloverAmount = dailyCalc.rolloverFromPreviousDays;
      } else {
        dailyRav = RavFormulas.calculateDailyRav({
          initialRavM: Number(cycle.initial_rav_m),
          totalSpentPriorInCycle: Math.max(0, totalSpent - spentToday),
          remainingDays: metrics.remainingDays,
          strategy: user.weekend_strategy || 'DYNAMIC_WEIGHT',
          isWeekendToday: isWeekend,
          referenceDate: now
        });
      }

      const pockets = RavPockets.distribute(dailyRav, spentTodayByPocket);

      return {
        cycle: {
          id: cycle.id,
          startDate: cycleStartIso,
          endDate: cycleEndIso,
          declaredNetIncome: Number(cycle.declared_net_income),
          totalFixedCharges: Number(cycle.total_fixed_charges),
          sanctuarySavings: Number(cycle.sanctuary_savings),
          initialRavM: Number(cycle.initial_rav_m),
          totalSpentInCycle: totalSpent,
          payFrequency,
          payDayOfMonth: inferredPayDay,
          payDayOfWeek: user.pay_day_of_week ?? 5,
          payAnchorDate: user.pay_anchor_date || cycleStartIso,
          workingDaysPerMonth,
          enableDailyRollover,
          fixedChargesProvision: budgetBreakdown.fixedChargesProvision,
          savingsProvision: budgetBreakdown.savingsProvision
        },
        metrics,
        dailyRav,
        spentToday,
        remainingToday: Math.max(0, dailyRav - spentToday),
        rolloverAmount,
        dailyIncomes,
        currency: user.currency,
        weekendStrategy: user.weekend_strategy || 'DYNAMIC_WEIGHT',
        trackingMode: user.tracking_mode || 'POCKETS',
        pockets
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur lors du calcul du cycle', details: err.message });
    }
  });

  // Calibrer ou renouveler un cycle (supporte DAILY, WEEKLY, BIWEEKLY, SEMI_MONTHLY, MONTHLY)
  fastify.post('/calibrate', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };
    const {
      declaredNetIncome,
      totalFixedCharges: rawTotalFixed,
      fixedCharges = [],
      sanctuarySavings = 0,
      payFrequency = 'MONTHLY',
      payDayOfMonth = 28,
      payDayOfWeek = 5,
      payAnchorDate,
      workingDaysPerMonth = 26,
      enableDailyRollover = true,
      weekendStrategy = 'DYNAMIC_WEIGHT'
    } = request.body as any;

    try {
      await ensurePayScheduleSchema();

      const totalFixedCharges = rawTotalFixed !== undefined && rawTotalFixed !== null
        ? Number(rawTotalFixed)
        : Array.isArray(fixedCharges)
          ? fixedCharges.reduce((acc: number, fc: any) => acc + (Number(fc.amount) || 0), 0)
          : 0;

      const freq = (['DAILY', 'WEEKLY', 'BIWEEKLY', 'SEMI_MONTHLY', 'MONTHLY'].includes(payFrequency)
        ? payFrequency
        : 'MONTHLY') as PayFrequency;

      const now = new Date();
      const resolvedAnchorDate = payAnchorDate || toYmd(now);

      const budgetCalc = RavFormulas.calculateCycleBudget({
        incomePerPay: Number(declaredNetIncome) || 0,
        monthlyFixedCharges: totalFixedCharges,
        monthlySanctuarySavings: Number(sanctuarySavings) || 0,
        payFrequency: freq,
        workingDaysPerMonth: Number(workingDaysPerMonth) || 26
      });

      const initialRavM = budgetCalc.cycleBudget;

      const metrics = RavFormulas.computeCycleMetricsForSchedule(
        {
          payFrequency: freq,
          payDayOfMonth: Number(payDayOfMonth) || 28,
          payDayOfWeek: payDayOfWeek !== undefined ? Number(payDayOfWeek) : 5,
          payAnchorDate: resolvedAnchorDate,
          workingDaysPerMonth: Number(workingDaysPerMonth) || 26
        },
        now
      );

      // Désactiver les cycles précédents
      await query(`UPDATE cycles SET is_active = FALSE WHERE user_id = $1`, [userId]);

      // Mettre à jour les préférences de fréquence & stratégie de l'utilisateur
      await query(
        `UPDATE users
         SET weekend_strategy = $1,
             pay_frequency = $2,
             pay_day_of_month = $3,
             pay_day_of_week = $4,
             pay_anchor_date = $5,
             working_days_per_month = $6,
             enable_daily_rollover = $7,
             updated_at = NOW()
         WHERE id = $8`,
        [
          weekendStrategy,
          freq,
          Number(payDayOfMonth) || 28,
          payDayOfWeek !== undefined ? Number(payDayOfWeek) : 5,
          resolvedAnchorDate,
          Number(workingDaysPerMonth) || 26,
          enableDailyRollover !== false,
          userId
        ]
      );

      // Insérer le nouveau cycle
      const cycleRows = await query(
        `INSERT INTO cycles (user_id, start_date, end_date, declared_net_income, sanctuary_savings, total_fixed_charges, initial_rav_m, pay_frequency, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE)
         RETURNING *`,
        [
          userId,
          toYmd(metrics.cycleStartDate),
          toYmd(metrics.cycleEndDate),
          Number(declaredNetIncome) || 0,
          Number(sanctuarySavings) || 0,
          totalFixedCharges,
          initialRavM,
          freq
        ]
      );

      return {
        message: 'Cycle calibré avec succès',
        cycle: cycleRows[0],
        initialRavM,
        fixedChargesProvision: budgetCalc.fixedChargesProvision,
        savingsProvision: budgetCalc.savingsProvision,
        payFrequency: freq,
        metrics
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur lors de la calibration', details: err.message });
    }
  });

  // Ajouter un encaissement / gain journalier (plusieurs tâches possibles le même jour)
  fastify.post('/daily-income', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };
    const { amount, incomeDate, note = '', clientSyncId } = request.body as any;

    const numAmount = Number(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return reply.status(400).send({ error: 'Montant d\'encaissement invalide (> 0 requis)' });
    }

    try {
      await ensurePayScheduleSchema();
      const targetDate = incomeDate ? String(incomeDate).split('T')[0] : toYmd(new Date());

      const rows = await query(
        `INSERT INTO daily_incomes (user_id, income_date, amount, note, client_sync_id, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
         ON CONFLICT (client_sync_id) DO UPDATE SET amount = EXCLUDED.amount, note = EXCLUDED.note, updated_at = NOW()
         RETURNING id, TO_CHAR(income_date, 'YYYY-MM-DD') AS date, amount, note,
                   client_sync_id AS "clientSyncId", created_at AS "createdAt", updated_at AS "updatedAt"`,
        [userId, targetDate, numAmount, note || '', clientSyncId || null]
      );

      return {
        success: true,
        dailyIncome: {
          ...rows[0],
          amount: Number(rows[0].amount)
        }
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur lors de la sauvegarde de l\'encaissement', details: err.message });
    }
  });

  // Supprimer un encaissement journalier par ID ou clientSyncId
  fastify.delete('/daily-income/:id', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };
    const { id } = request.params as { id: string };

    try {
      await ensurePayScheduleSchema();
      await query(
        `DELETE FROM daily_incomes WHERE (id::text = $1 OR client_sync_id::text = $1) AND user_id = $2`,
        [id, userId]
      );
      return { success: true };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur lors de la suppression', details: err.message });
    }
  });

  // Récupérer l'historique des encaissements journaliers
  fastify.get('/daily-incomes', {
    onRequest: [fastify.authenticate]
  }, async (request, reply) => {
    const { userId } = request.user as { userId: string };

    try {
      await ensurePayScheduleSchema();
      const rows = await query(
        `SELECT id, TO_CHAR(income_date, 'YYYY-MM-DD') AS date, amount, note,
                client_sync_id AS "clientSyncId", created_at AS "createdAt", updated_at AS "updatedAt"
         FROM daily_incomes
         WHERE user_id = $1
         ORDER BY income_date DESC, created_at DESC
         LIMIT 120`,
        [userId]
      );

      return {
        dailyIncomes: rows.map(r => ({
          id: r.id,
          date: r.date,
          amount: Number(r.amount),
          note: r.note || '',
          clientSyncId: r.clientSyncId || r.id,
          createdAt: r.createdAt || r.updatedAt,
          updatedAt: r.updatedAt
        }))
      };
    } catch (err: any) {
      return reply.status(500).send({ error: 'Erreur chargement encaissements journaliers', details: err.message });
    }
  });
};
