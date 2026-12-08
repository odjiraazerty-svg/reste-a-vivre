import { WeekendStrategy, CycleMetrics, PayFrequency, PayScheduleConfig } from './types';

function toLocalMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function parseLocalDate(dateStr: string): Date | null {
  const parts = String(dateStr).split('T')[0].split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function formatDateYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class RavFormulas {
  /**
   * Retourne le diviseur de proratisation des charges fixes / épargne mensuelles par cycle
   * - MONTHLY      : ÷ 1
   * - SEMI_MONTHLY : ÷ 2
   * - BIWEEKLY     : ÷ 2
   * - WEEKLY       : ÷ 4 (prudent : couvre 100% du mois, 5e semaine = bonus épargne)
   * - DAILY        : ÷ jours travaillés/mois (défaut 26)
   */
  public static getMonthlyToCycleDivisor(
    payFrequency: PayFrequency = 'MONTHLY',
    workingDaysPerMonth: number = 26
  ): number {
    switch (payFrequency) {
      case 'DAILY':
        return Math.max(1, Math.min(31, Math.round(workingDaysPerMonth || 26)));
      case 'WEEKLY':
        return 4;
      case 'BIWEEKLY':
      case 'SEMI_MONTHLY':
        return 2;
      case 'MONTHLY':
      default:
        return 1;
    }
  }

  /**
   * Calcule les provisions de charges fixes & épargne pour un cycle donné
   * ainsi que le budget disponible du cycle (RAVc).
   */
  public static calculateCycleBudget(params: {
    incomePerPay: number;
    monthlyFixedCharges: number;
    monthlySanctuarySavings: number;
    payFrequency?: PayFrequency;
    workingDaysPerMonth?: number;
  }): {
    fixedChargesProvision: number;
    savingsProvision: number;
    cycleBudget: number;
    divisor: number;
  } {
    const frequency = params.payFrequency || 'MONTHLY';
    const divisor = this.getMonthlyToCycleDivisor(frequency, params.workingDaysPerMonth);

    const income = Math.max(0, params.incomePerPay || 0);
    const fixedProvision = Number((Math.max(0, params.monthlyFixedCharges || 0) / divisor).toFixed(2));
    const savingsProvision = Number((Math.max(0, params.monthlySanctuarySavings || 0) / divisor).toFixed(2));
    const cycleBudget = Math.max(0, Number((income - (fixedProvision + savingsProvision)).toFixed(2)));

    return {
      fixedChargesProvision: fixedProvision,
      savingsProvision,
      cycleBudget,
      divisor
    };
  }

  /**
   * Calcule le RAV Mensuel Initial (RAVm)
   * Formule : RAVm = Revenus Nets Déclarés - (Charges Fixes + Épargne Sanctuarisée)
   */
  public static calculateInitialRavM(
    declaredNetIncome: number,
    totalFixedCharges: number,
    sanctuarySavings: number
  ): number {
    const income = Math.max(0, declaredNetIncome || 0);
    const fixed = Math.max(0, totalFixedCharges || 0);
    const savings = Math.max(0, sanctuarySavings || 0);

    const ravm = income - (fixed + savings);
    return Math.max(0, Number(ravm.toFixed(2)));
  }

  /**
   * Détermine les bornes et jours restants dans le cycle mensuel (rétrocompatible)
   */
  public static computeCycleMetrics(
    payDayOfMonth: number = 28,
    referenceDate: Date = new Date()
  ): CycleMetrics {
    return this.computeCycleMetricsForSchedule(
      { payFrequency: 'MONTHLY', payDayOfMonth },
      referenceDate
    );
  }

  /**
   * Détermine les bornes et jours restants pour n'importe quelle fréquence de paie :
   * DAILY (1j), WEEKLY (7j), BIWEEKLY (14j), SEMI_MONTHLY (1-15 / 16-fin), MONTHLY (28-31j)
   */
  public static computeCycleMetricsForSchedule(
    schedule: PayScheduleConfig,
    referenceDate: Date = new Date()
  ): CycleMetrics {
    const frequency = schedule.payFrequency || 'MONTHLY';
    const now = toLocalMidnight(referenceDate);
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const currentDay = now.getDate();
    const msPerDay = 1000 * 60 * 60 * 24;

    let cycleStartDate: Date;
    let cycleEndDate: Date;

    if (frequency === 'DAILY') {
      cycleStartDate = new Date(now);
      cycleEndDate = new Date(now);
    } else if (frequency === 'WEEKLY') {
      const targetDow = schedule.payDayOfWeek !== undefined ? ((schedule.payDayOfWeek % 7) + 7) % 7 : 5;
      const diff = (now.getDay() - targetDow + 7) % 7;
      cycleStartDate = new Date(currentYear, currentMonth, currentDay - diff);
      cycleEndDate = new Date(cycleStartDate.getFullYear(), cycleStartDate.getMonth(), cycleStartDate.getDate() + 6);
    } else if (frequency === 'SEMI_MONTHLY') {
      if (currentDay <= 15) {
        cycleStartDate = new Date(currentYear, currentMonth, 1);
        cycleEndDate = new Date(currentYear, currentMonth, 15);
      } else {
        cycleStartDate = new Date(currentYear, currentMonth, 16);
        cycleEndDate = new Date(currentYear, currentMonth + 1, 0); // Dernier jour du mois
      }
    } else if (frequency === 'BIWEEKLY') {
      const anchor = schedule.payAnchorDate ? parseLocalDate(schedule.payAnchorDate) : null;
      const baseAnchor = anchor || now;
      const deltaDays = Math.round((now.getTime() - baseAnchor.getTime()) / msPerDay);
      const offset = ((deltaDays % 14) + 14) % 14;
      cycleStartDate = new Date(currentYear, currentMonth, currentDay - offset);
      cycleEndDate = new Date(cycleStartDate.getFullYear(), cycleStartDate.getMonth(), cycleStartDate.getDate() + 13);
    } else {
      const rawPayDay = Math.max(1, Math.min(31, schedule.payDayOfMonth || 28));
      const clampDay = (year: number, month: number, day: number) => {
        const lastDay = new Date(year, month + 1, 0).getDate();
        return Math.min(day, lastDay);
      };

      const thisMonthPayDay = clampDay(currentYear, currentMonth, rawPayDay);
      if (currentDay >= thisMonthPayDay) {
        cycleStartDate = new Date(currentYear, currentMonth, thisMonthPayDay);
        const nextMonthPayDay = clampDay(currentYear, currentMonth + 1, rawPayDay);
        cycleEndDate = new Date(currentYear, currentMonth + 1, nextMonthPayDay - 1);
      } else {
        const prevMonthPayDay = clampDay(currentYear, currentMonth - 1, rawPayDay);
        cycleStartDate = new Date(currentYear, currentMonth - 1, prevMonthPayDay);
        cycleEndDate = new Date(currentYear, currentMonth, thisMonthPayDay - 1);
      }
    }

    const totalDays = Math.max(1, Math.round((cycleEndDate.getTime() - cycleStartDate.getTime()) / msPerDay) + 1);
    const elapsedDays = Math.max(1, Math.min(totalDays, Math.round((now.getTime() - cycleStartDate.getTime()) / msPerDay) + 1));
    const remainingDays = Math.max(1, Math.round((cycleEndDate.getTime() - now.getTime()) / msPerDay) + 1);

    return {
      cycleStartDate,
      cycleEndDate,
      totalDays,
      elapsedDays,
      remainingDays,
      payFrequency: frequency
    };
  }

  /**
   * Compte exactement le nombre de samedis/dimanches restants sur `remainingDays` jours à partir de `referenceDate`
   */
  public static countRemainingWeekendDays(
    remainingDays: number,
    referenceDate: Date = new Date()
  ): number {
    const start = toLocalMidnight(referenceDate);
    let count = 0;
    const days = Math.max(1, Math.round(remainingDays));
    for (let i = 0; i < days; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const dow = d.getDay();
      if (dow === 0 || dow === 6) count++;
    }
    return count;
  }

  /**
   * Calcule le RAV Quotidien Opérationnel (RAVq) avec lissage continu et gestion du week-end
   */
  public static calculateDailyRav(params: {
    initialRavM: number;
    totalSpentPriorInCycle: number;
    remainingDays: number;
    strategy: WeekendStrategy;
    isWeekendToday: boolean;
    weekendPackReserve?: number;
    referenceDate?: Date;
  }): number {
    const {
      initialRavM,
      totalSpentPriorInCycle,
      remainingDays,
      strategy,
      isWeekendToday,
      weekendPackReserve = 0,
      referenceDate
    } = params;

    const remainingCycleBudget = Math.max(0, initialRavM - totalSpentPriorInCycle);

    if (remainingDays <= 1) {
      return Number(remainingCycleBudget.toFixed(2));
    }

    if (strategy === 'DYNAMIC_WEIGHT') {
      const todayWeight = isWeekendToday ? 2.0 : 1.0;
      const weekendDaysRemaining = referenceDate
        ? this.countRemainingWeekendDays(remainingDays, referenceDate)
        : Math.round(remainingDays * (2 / 7));
      const weekdayDaysRemaining = Math.max(0, remainingDays - weekendDaysRemaining);
      const totalWeightedDays = Math.max(1, (weekdayDaysRemaining * 1.0) + (weekendDaysRemaining * 2.0));

      const dailyAllocation = (remainingCycleBudget / totalWeightedDays) * todayWeight;
      return Number(dailyAllocation.toFixed(2));
    }

    if (strategy === 'WEEKEND_PACK') {
      if (isWeekendToday) {
        const weekendDaysRemaining = Math.max(
          1,
          referenceDate
            ? this.countRemainingWeekendDays(remainingDays, referenceDate)
            : Math.round(remainingDays * (2 / 7))
        );
        const weekendShare = weekendPackReserve > 0
          ? weekendPackReserve / 2
          : (remainingCycleBudget * 0.4) / weekendDaysRemaining;
        return Number(weekendShare.toFixed(2));
      } else {
        const weekendDaysRemaining = referenceDate
          ? this.countRemainingWeekendDays(remainingDays, referenceDate)
          : Math.round(remainingDays * (2 / 7));
        const weekdayDaysRemaining = Math.max(1, remainingDays - weekendDaysRemaining);
        const weekdayShare = (remainingCycleBudget * 0.6) / weekdayDaysRemaining;
        return Number(weekdayShare.toFixed(2));
      }
    }

    // Stratégie Rollover / Uniforme
    const flatAllocation = remainingCycleBudget / remainingDays;
    return Number(flatAllocation.toFixed(2));
  }

  /**
   * Calcul dédié au mode JOURNALIER (payFrequency === 'DAILY') — 100% Argent Réel :
   * - Chaque journée démarre à 0 (+ Report réel de la veille)
   * - Cumule plusieurs encaissements/tâches reçus dans la même journée
   * - Prélève la Part loyer/factures & épargne UNE SEULE FOIS par jour travaillé (plafonnée au total du jour)
   * - Reporte automatiquement (Rollover) le surplus non dépensé sur le lendemain
   */
  public static calculateDailyModeBudget(params: {
    defaultDailyIncome?: number; // Conservé pour rétrocompatibilité, non utilisé en mode 100% réel
    monthlyFixedCharges: number;
    monthlySanctuarySavings: number;
    workingDaysPerMonth?: number;
    enableRollover?: boolean;
    rolloverStartDate?: string; // YYYY-MM-DD (début suivi mode journalier)
    dailyIncomesByDate: Record<string, number>; // SOMME des encaissements réels par date YYYY-MM-DD
    expensesByDate: Record<string, number>;     // dépenses cumulées par date YYYY-MM-DD
    referenceDate?: Date;
  }): {
    todayIncome: number;
    isCustomTodayIncome: boolean;
    fixedChargesProvisionToday: number;
    savingsProvisionToday: number;
    todayNetBudget: number;
    rolloverFromPreviousDays: number;
    totalAvailableToday: number;
    provisionedDaysThisMonth: number;
    monthlyFixedProvisioned: number;
  } {
    const now = toLocalMidnight(params.referenceDate || new Date());
    const todayStr = formatDateYmd(now);
    const divisor = this.getMonthlyToCycleDivisor('DAILY', params.workingDaysPerMonth);
    const fixedPerDay = Number((Math.max(0, params.monthlyFixedCharges || 0) / divisor).toFixed(2));
    const savingsPerDay = Number((Math.max(0, params.monthlySanctuarySavings || 0) / divisor).toFixed(2));

    // Borne de début de cumul pour le mois en cours (max entre le 1er du mois et rolloverStartDate)
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const parsedStart = params.rolloverStartDate ? parseLocalDate(params.rolloverStartDate) : null;
    const windowStart = parsedStart && parsedStart > monthStart ? parsedStart : monthStart;

    let runningRollover = 0;
    let provisionedDaysThisMonth = 0;
    let cumulativeFixedProvisioned = 0;

    // Parcourir les jours précédents du mois depuis windowStart jusqu'à hier (100% argent réel)
    const cursor = new Date(windowStart);
    while (cursor < now) {
      const dStr = formatDateYmd(cursor);
      const dayIncome = Math.max(0, params.dailyIncomesByDate[dStr] || 0);
      const dayFixedProv = dayIncome > 0 ? Math.min(dayIncome, fixedPerDay) : 0;
      const dayRemainingAfterFixed = Math.max(0, dayIncome - dayFixedProv);
      const daySavingsProv = dayIncome > 0 ? Math.min(dayRemainingAfterFixed, savingsPerDay) : 0;

      if (dayIncome > 0) {
        provisionedDaysThisMonth += 1;
        cumulativeFixedProvisioned += dayFixedProv;
      }

      const dayNetBudget = Math.max(0, Number((dayIncome - dayFixedProv - daySavingsProv).toFixed(2)));
      const daySpent = Math.max(0, params.expensesByDate[dStr] || 0);

      if (params.enableRollover !== false) {
        runningRollover = Math.max(0, Number((runningRollover + dayNetBudget - daySpent).toFixed(2)));
      }
      cursor.setDate(cursor.getDate() + 1);
    }

    // Aujourd'hui : uniquement la somme des gains réellement encaissés aujourd'hui
    const todayIncome = Math.max(0, Number((params.dailyIncomesByDate[todayStr] || 0).toFixed(2)));
    const isCustomTodayIncome = todayIncome > 0;

    // Prélèvement plafonné à 1 fois par jour même si plusieurs tâches sont encaissées
    const fixedChargesProvisionToday = todayIncome > 0 ? Math.min(todayIncome, fixedPerDay) : 0;
    const remainingAfterFixed = Math.max(0, todayIncome - fixedChargesProvisionToday);
    const savingsProvisionToday = todayIncome > 0 ? Math.min(remainingAfterFixed, savingsPerDay) : 0;
    const todayNetBudget = Math.max(0, Number((todayIncome - fixedChargesProvisionToday - savingsProvisionToday).toFixed(2)));

    if (todayIncome > 0) {
      provisionedDaysThisMonth += 1;
      cumulativeFixedProvisioned += fixedChargesProvisionToday;
    }

    const rolloverFromPreviousDays = params.enableRollover !== false ? runningRollover : 0;
    const totalAvailableToday = Number((todayNetBudget + rolloverFromPreviousDays).toFixed(2));
    const monthlyFixedProvisioned = Number(
      Math.min(params.monthlyFixedCharges || 0, cumulativeFixedProvisioned).toFixed(2)
    );

    return {
      todayIncome,
      isCustomTodayIncome,
      fixedChargesProvisionToday: Number(fixedChargesProvisionToday.toFixed(2)),
      savingsProvisionToday: Number(savingsProvisionToday.toFixed(2)),
      todayNetBudget,
      rolloverFromPreviousDays,
      totalAvailableToday,
      provisionedDaysThisMonth,
      monthlyFixedProvisioned
    };
  }
}
