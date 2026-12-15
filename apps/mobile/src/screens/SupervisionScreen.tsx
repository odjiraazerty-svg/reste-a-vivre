import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  SafeAreaView,
  RefreshControl
} from 'react-native';
import Svg, { Rect, Line, Circle, G, Polyline, Polygon, Text as SvgText } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import {
  RavFormulas,
  RavPockets,
  ExpenseRecord,
  DynamicPocketDefinition,
  PayFrequency,
  DailyIncomeRecord
} from '@rav/engine';
import { StorageService, UserProfileCalibration, TrackingMode } from '../services/storage';
import { ApiService } from '../services/api';
import { exportReportAsPdf, exportReportAsWord } from '../services/reportExport';
import { ProGateCard } from '../components/ProGateCard';
import { useTheme } from '../theme/ThemeContext';
import { colors } from '../theme/colors';

type PeriodFilter = 'CYCLE' | '7D' | '30D' | 'ALL';
type AppTab = 'DASH' | 'SUPERVISION' | 'SETTINGS' | 'AUDIT' | 'HISTORY';

interface SupervisionScreenProps {
  currentUser?: any;
  isPro?: boolean;
  onOpenProModal?: () => void;
  onNavigate?: (tab: AppTab) => void;
}

interface PocketAnalytics {
  id: string;
  name: string;
  icon: string;
  color: string;
  targetPercentage: number;
  allocatedCycle: number;
  spent: number;
  remaining: number;
  consumptionRatio: number; // spent / allocatedCycle
  shareOfTotalSpent: number; // spent / totalSpent
  count: number;
}

interface DayBarItem {
  dateStr: string;
  shortLabel: string;
  fullLabel: string;
  amount: number;
  count: number;
  isToday: boolean;
}

const DAY_LABELS_FR = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];

function toDateStr(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatAmount(value: number, currency: string): string {
  const absVal = Math.abs(value);
  const formatted = currency === 'FCFA'
    ? Math.round(absVal).toLocaleString('fr-FR')
    : absVal.toFixed(2);
  return `${value < 0 ? '-' : ''}${formatted} ${currency}`;
}

export const SupervisionScreen: React.FC<SupervisionScreenProps> = ({
  currentUser,
  isPro = false,
  onOpenProModal,
  onNavigate
}) => {
  const { colors: themeColors, isDark } = useTheme();
  const [period, setPeriod] = useState<PeriodFilter>('CYCLE');
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [dailyIncomes, setDailyIncomes] = useState<DailyIncomeRecord[]>([]);
  const [pockets, setPockets] = useState<DynamicPocketDefinition[]>(RavPockets.getDefaultPockets());
  const [trackingMode, setTrackingMode] = useState<TrackingMode>('POCKETS');
  const [calibration, setCalibration] = useState<UserProfileCalibration | null>(null);
  const [currency, setCurrency] = useState<string>('€');
  const [refreshing, setRefreshing] = useState(false);
  const [selectedBarIndex, setSelectedBarIndex] = useState<number | null>(null);
  const [selectedCurveIndex, setSelectedCurveIndex] = useState<number | null>(null);
  const [exportToast, setExportToast] = useState<string | null>(null);

  const loadData = async () => {
    const [localExpenses, localPockets, calib, storedUser, localDailyIncomes, mode] = await Promise.all([
      StorageService.getLocalExpenses(),
      StorageService.getLocalPockets(),
      StorageService.getProfileCalibration(),
      currentUser ? Promise.resolve(currentUser) : StorageService.getCurrentUser(),
      StorageService.getDailyIncomes(),
      StorageService.getTrackingMode()
    ]);

    setExpenses(localExpenses || []);
    setDailyIncomes(localDailyIncomes || []);
    setTrackingMode(mode);
    if (localPockets && localPockets.length > 0) {
      setPockets(localPockets);
    }
    setCalibration(calib);

    const activeUser = currentUser || storedUser;
    if (activeUser?.currency) {
      const symbolMap: Record<string, string> = {
        EUR: '€',
        FCFA: 'FCFA',
        USD: '$',
        CHF: 'CHF'
      };
      setCurrency(symbolMap[activeUser.currency] || activeUser.currency);
    }
  };

  useEffect(() => {
    loadData();
    ApiService.hydrateFromRemote().then(() => loadData()).catch(() => {});
  }, [currentUser]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await ApiService.hydrateFromRemote();
    await loadData();
    setRefreshing(false);
  };

  const handleSelectPeriod = (next: PeriodFilter) => {
    try {
      Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
    } catch (e) {}
    setPeriod(next);
    setSelectedBarIndex(null);
  };

  // Résolution fiable de la poche associée à une dépense (cohérent avec HistoryScreen)
  const resolvePocketId = (exp: ExpenseRecord): string => {
    if (!exp.pocketKey || String(exp.pocketKey).toUpperCase() === 'FREE') {
      return 'FREE';
    }

    const byId = pockets.find(p => p.id === exp.pocketKey);
    if (byId) return byId.id;

    const byName = pockets.find(
      p => p.name.toLowerCase() === (exp.label || '').toLowerCase()
    );
    if (byName) return byName.id;

    const keyLower = String(exp.pocketKey).toLowerCase().replace('pocket_', '');
    const byKey = pockets.find(
      p =>
        p.id.toLowerCase().includes(keyLower) ||
        p.name.toLowerCase().includes(keyLower)
    );
    if (byKey) return byKey.id;

    return pockets[0]?.id || String(exp.pocketKey);
  };

  const payFrequency: PayFrequency = calibration?.payFrequency || 'MONTHLY';
  const payDay = calibration?.payDayOfMonth || 28;
  const workingDaysPerMonth = calibration?.workingDaysPerMonth || 26;
  const cycleMetrics = useMemo(
    () =>
      RavFormulas.computeCycleMetricsForSchedule({
        payFrequency,
        payDayOfMonth: payDay,
        payDayOfWeek: calibration?.payDayOfWeek ?? 5,
        payAnchorDate: calibration?.payAnchorDate,
        workingDaysPerMonth
      }),
    [payFrequency, payDay, calibration?.payDayOfWeek, calibration?.payAnchorDate, workingDaysPerMonth]
  );

  const netIncome = calibration?.netIncome || 0;
  const fixedCharges = calibration?.fixedChargesTotal || 0;
  const sanctuarySavings = calibration?.sanctuarySavings || 0;

  const budgetCalc = useMemo(
    () =>
      RavFormulas.calculateCycleBudget({
        incomePerPay: netIncome,
        monthlyFixedCharges: fixedCharges,
        monthlySanctuarySavings: sanctuarySavings,
        payFrequency,
        workingDaysPerMonth
      }),
    [netIncome, fixedCharges, sanctuarySavings, payFrequency, workingDaysPerMonth]
  );

  const dailyModeStats = useMemo(() => {
    if (payFrequency !== 'DAILY') return null;
    const dailyIncomesByDate: Record<string, number> = {};
    dailyIncomes.forEach(r => {
      dailyIncomesByDate[r.date] = (dailyIncomesByDate[r.date] || 0) + r.amount;
    });
    const expensesByDate: Record<string, number> = {};
    expenses.forEach(e => {
      expensesByDate[e.date] = (expensesByDate[e.date] || 0) + e.amount;
    });
    return RavFormulas.calculateDailyModeBudget({
      monthlyFixedCharges: fixedCharges,
      monthlySanctuarySavings: sanctuarySavings,
      workingDaysPerMonth,
      enableRollover: calibration?.enableDailyRollover !== false,
      rolloverStartDate:
        calibration?.payAnchorDate ||
        (calibration?.updatedAt ? calibration.updatedAt.split('T')[0] : toDateStr(new Date())),
      dailyIncomesByDate,
      expensesByDate
    });
  }, [payFrequency, dailyIncomes, expenses, fixedCharges, sanctuarySavings, workingDaysPerMonth, calibration]);

  const monthlyBudget =
    payFrequency === 'DAILY' && dailyModeStats
      ? dailyModeStats.totalAvailableToday
      : calibration?.monthlyRav ?? budgetCalc.cycleBudget;

  const hasCalibration = calibration !== null && (payFrequency === 'DAILY' || monthlyBudget > 0 || netIncome > 0);

  const cycleBudgetLabelMap: Record<PayFrequency, string> = {
    DAILY: 'BUDGET DU JOUR (+ REPORT)',
    WEEKLY: 'BUDGET SEMAINE',
    SEMI_MONTHLY: 'BUDGET QUINZAINE',
    BIWEEKLY: 'BUDGET QUINZAINE (14J)',
    MONTHLY: 'BUDGET MENSUEL'
  };

  // Estimation de la provision charges fixes accumulée ce mois (pour profils Jour / Semaine / Quinzaine)
  const monthlyProvisionProgress = useMemo(() => {
    if (payFrequency === 'MONTHLY' || fixedCharges <= 0) return null;
    const nowDate = new Date();
    const dayOfMonth = nowDate.getDate();

    let coveredAmount = 0;
    let subtitle = '';
    if (payFrequency === 'DAILY' && dailyModeStats) {
      coveredAmount = dailyModeStats.monthlyFixedProvisioned;
      subtitle = `${dailyModeStats.provisionedDaysThisMonth} j mis de côté × ${formatAmount(budgetCalc.fixedChargesProvision, currency)}/j`;
    } else if (payFrequency === 'WEEKLY') {
      const weeksElapsed = Math.min(4, Math.max(1, Math.ceil(dayOfMonth / 7)));
      coveredAmount = Math.min(fixedCharges, weeksElapsed * budgetCalc.fixedChargesProvision);
      subtitle = `${weeksElapsed}/4 semaines mises de côté (${formatAmount(budgetCalc.fixedChargesProvision, currency)}/sem)`;
    } else {
      const halvesElapsed = dayOfMonth > 15 ? 2 : 1;
      coveredAmount = Math.min(fixedCharges, halvesElapsed * budgetCalc.fixedChargesProvision);
      subtitle = `${halvesElapsed}/2 quinzaines mises de côté (${formatAmount(budgetCalc.fixedChargesProvision, currency)}/quinz.)`;
    }

    const pct = Math.min(100, Math.round((coveredAmount / fixedCharges) * 100));
    return { coveredAmount, targetAmount: fixedCharges, pct, subtitle };
  }, [payFrequency, fixedCharges, dailyModeStats, budgetCalc.fixedChargesProvision, currency]);

  // Suivi de la part Épargne accumulée ce mois (pour profils Jour / Semaine / Quinzaine)
  const monthlySavingsProgress = useMemo(() => {
    if (payFrequency === 'MONTHLY' || sanctuarySavings <= 0) return null;
    const nowDate = new Date();
    const dayOfMonth = nowDate.getDate();

    let coveredAmount = 0;
    let subtitle = '';
    if (payFrequency === 'DAILY') {
      const monthPrefix = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-`;
      const monthGainsByDate: Record<string, number> = {};
      dailyIncomes.forEach(item => {
        if (item.date.startsWith(monthPrefix)) {
          monthGainsByDate[item.date] = (monthGainsByDate[item.date] || 0) + item.amount;
        }
      });

      let savedDays = 0;
      Object.values(monthGainsByDate).forEach(daySum => {
        if (daySum > 0) {
          const afterFixed = Math.max(0, daySum - budgetCalc.fixedChargesProvision);
          const daySaved = Math.min(afterFixed, budgetCalc.savingsProvision);
          if (daySaved > 0) {
            coveredAmount += daySaved;
            savedDays += 1;
          }
        }
      });
      coveredAmount = Math.min(sanctuarySavings, Number(coveredAmount.toFixed(2)));
      subtitle = `${savedDays} j mis de côté × ${formatAmount(budgetCalc.savingsProvision, currency)}/j`;
    } else if (payFrequency === 'WEEKLY') {
      const weeksElapsed = Math.min(4, Math.max(1, Math.ceil(dayOfMonth / 7)));
      coveredAmount = Math.min(sanctuarySavings, weeksElapsed * budgetCalc.savingsProvision);
      subtitle = `${weeksElapsed}/4 semaines mises de côté (${formatAmount(budgetCalc.savingsProvision, currency)}/sem)`;
    } else {
      const halvesElapsed = dayOfMonth > 15 ? 2 : 1;
      coveredAmount = Math.min(sanctuarySavings, halvesElapsed * budgetCalc.savingsProvision);
      subtitle = `${halvesElapsed}/2 quinzaines mises de côté (${formatAmount(budgetCalc.savingsProvision, currency)}/quinz.)`;
    }

    const pct = Math.min(100, Math.round((coveredAmount / sanctuarySavings) * 100));
    return { coveredAmount, targetAmount: sanctuarySavings, pct, subtitle };
  }, [
    payFrequency,
    sanctuarySavings,
    dailyIncomes,
    budgetCalc.fixedChargesProvision,
    budgetCalc.savingsProvision,
    currency
  ]);

  // Filtrage des dépenses selon la période sélectionnée
  const today = new Date();
  const todayStr = toDateStr(today);
  const cycleStartStr = toDateStr(cycleMetrics.cycleStartDate);
  const cycleEndStr = toDateStr(cycleMetrics.cycleEndDate);

  const cycleExpenses = useMemo(() => {
    return expenses.filter(e => e.date >= cycleStartStr && e.date <= cycleEndStr);
  }, [expenses, cycleStartStr, cycleEndStr]);

  const periodExpenses = useMemo(() => {
    if (period === 'ALL') return expenses;
    if (period === 'CYCLE') return cycleExpenses;

    const daysBack = period === '7D' ? 6 : 29;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - daysBack);
    const cutoffStr = toDateStr(cutoff);
    return expenses.filter(e => e.date >= cutoffStr && e.date <= todayStr);
  }, [expenses, cycleExpenses, period, todayStr]);

  // Indicateurs globaux du cycle
  const spentInCycle = useMemo(
    () => cycleExpenses.reduce((sum, e) => sum + e.amount, 0),
    [cycleExpenses]
  );
  const spentInPeriod = useMemo(
    () => periodExpenses.reduce((sum, e) => sum + e.amount, 0),
    [periodExpenses]
  );

  const remainingCycleBudget = monthlyBudget - spentInCycle;
  const budgetConsumedPct = monthlyBudget > 0 ? (spentInCycle / monthlyBudget) * 100 : 0;
  const timeElapsedPct =
    cycleMetrics.totalDays > 0
      ? (cycleMetrics.elapsedDays / cycleMetrics.totalDays) * 100
      : 0;

  // Rythme journalier & Projection fin de cycle
  const avgDailySpentCycle =
    cycleMetrics.elapsedDays > 0 ? spentInCycle / cycleMetrics.elapsedDays : 0;
  const dailyBudgetTarget =
    cycleMetrics.totalDays > 0 ? monthlyBudget / cycleMetrics.totalDays : 0;
  const dailyBudgetRemainingAllowance =
    cycleMetrics.remainingDays > 0
      ? Math.max(0, remainingCycleBudget) / cycleMetrics.remainingDays
      : 0;

  const projectedCycleTotal = avgDailySpentCycle * cycleMetrics.totalDays;
  const projectedEndBalance = monthlyBudget - projectedCycleTotal;

  // Jours sans dépense sur le cycle écoulé
  const uniqueSpendDaysInCycle = useMemo(() => {
    return new Set(cycleExpenses.map(e => e.date)).size;
  }, [cycleExpenses]);
  const noSpendDays = Math.max(0, cycleMetrics.elapsedDays - uniqueSpendDaysInCycle);

  // Ticket moyen sur la période
  const avgTicket = periodExpenses.length > 0 ? spentInPeriod / periodExpenses.length : 0;

  // Analyse par poche (mode Poches) OU par libellé (mode Saisie Libre)
  const pocketAnalytics: PocketAnalytics[] = useMemo(() => {
    const fallbackColors = [
      themeColors.pocketFood,
      themeColors.pocketTransport,
      themeColors.pocketPleasure,
      themeColors.pocketCushion,
      themeColors.accentCyan,
      themeColors.accentViolet,
      '#10B981',
      '#F59E0B'
    ];

    if (trackingMode === 'FREE') {
      const byLabel: Record<string, { name: string; amount: number; count: number }> = {};
      for (const exp of periodExpenses) {
        const cleanLabel = (exp.label || 'Dépense libre').trim() || 'Dépense libre';
        const normKey = cleanLabel.toLowerCase();
        if (!byLabel[normKey]) {
          byLabel[normKey] = { name: cleanLabel, amount: 0, count: 0 };
        }
        byLabel[normKey].amount += exp.amount;
        byLabel[normKey].count += 1;
      }

      return Object.entries(byLabel)
        .map(([key, item], idx) => {
          const shareOfTotalSpent = spentInPeriod > 0 ? item.amount / spentInPeriod : 0;
          const consumptionRatio = monthlyBudget > 0 ? item.amount / monthlyBudget : 0;
          return {
            id: `free_${key}`,
            name: item.name,
            icon: '🧾',
            color: fallbackColors[idx % fallbackColors.length],
            targetPercentage: shareOfTotalSpent,
            allocatedCycle: monthlyBudget,
            spent: item.amount,
            remaining: Math.max(0, monthlyBudget - item.amount),
            consumptionRatio,
            shareOfTotalSpent,
            count: item.count
          };
        })
        .sort((a, b) => b.spent - a.spent);
    }

    const spentMap: Record<string, { amount: number; count: number }> = {};
    for (const exp of periodExpenses) {
      const pid = resolvePocketId(exp);
      if (!spentMap[pid]) spentMap[pid] = { amount: 0, count: 0 };
      spentMap[pid].amount += exp.amount;
      spentMap[pid].count += 1;
    }

    const periodScale =
      period === '7D'
        ? Math.min(1, 7 / Math.max(1, cycleMetrics.totalDays))
        : 1;

    const rows: PocketAnalytics[] = pockets
      .filter(p => !p.isArchived)
      .map((p, idx) => {
        const spent = spentMap[p.id]?.amount || 0;
        const count = spentMap[p.id]?.count || 0;
        const allocatedCycle = Number((monthlyBudget * p.targetPercentage * periodScale).toFixed(2));
        const remaining = allocatedCycle - spent;
        const consumptionRatio = allocatedCycle > 0 ? spent / allocatedCycle : 0;
        const shareOfTotalSpent = spentInPeriod > 0 ? spent / spentInPeriod : 0;

        return {
          id: p.id,
          name: p.name,
          icon: p.icon || '💼',
          color: p.colorHex || fallbackColors[idx % fallbackColors.length],
          targetPercentage: p.targetPercentage,
          allocatedCycle,
          spent,
          remaining,
          consumptionRatio,
          shareOfTotalSpent,
          count
        };
      });

    // Inclure les dépenses libres ponctuelles si présentes même en mode Poches
    if (spentMap['FREE'] && spentMap['FREE'].amount > 0) {
      const freeSpent = spentMap['FREE'].amount;
      rows.push({
        id: 'FREE',
        name: 'Dépenses libres',
        icon: '🧾',
        color: themeColors.accentCyan,
        targetPercentage: 0,
        allocatedCycle: 0,
        spent: freeSpent,
        remaining: 0,
        consumptionRatio: 0,
        shareOfTotalSpent: spentInPeriod > 0 ? freeSpent / spentInPeriod : 0,
        count: spentMap['FREE'].count
      });
    }

    return rows.sort((a, b) => b.spent - a.spent);
  }, [trackingMode, pockets, periodExpenses, monthlyBudget, spentInPeriod, period, cycleMetrics.totalDays, themeColors]);

  // Données du graphique en barres : 7 derniers jours
  const last7DaysBars: DayBarItem[] = useMemo(() => {
    const items: DayBarItem[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dStr = toDateStr(d);
      const dayExps = expenses.filter(e => e.date === dStr);
      const total = dayExps.reduce((s, e) => s + e.amount, 0);
      items.push({
        dateStr: dStr,
        shortLabel: i === 0 ? 'Auj.' : DAY_LABELS_FR[d.getDay()],
        fullLabel: `${DAY_LABELS_FR[d.getDay()]} ${d.getDate()}/${String(d.getMonth() + 1).padStart(2, '0')}`,
        amount: Number(total.toFixed(2)),
        count: dayExps.length,
        isToday: i === 0
      });
    }
    return items;
  }, [expenses]);

  // Statut global de santé budgétaire
  const healthStatus = useMemo(() => {
    if (!hasCalibration) {
      return {
        label: 'À calibrer',
        badgeBg: 'rgba(197, 161, 77, 0.16)',
        badgeBorder: 'rgba(197, 161, 77, 0.4)',
        badgeColor: themeColors.accentAmber,
        icon: '⚙️'
      };
    }

    const overBudget = remainingCycleBudget < 0;
    const paceDelta = budgetConsumedPct - timeElapsedPct;
    const hasOverPocket = pocketAnalytics.some(p => p.allocatedCycle > 0 && p.consumptionRatio > 1);
    const hasWarnPocket = pocketAnalytics.some(p => p.allocatedCycle > 0 && p.consumptionRatio >= 0.85);

    if (overBudget || paceDelta > 15 || (projectedEndBalance < -monthlyBudget * 0.1)) {
      return {
        label: 'Dérapage',
        badgeBg: 'rgba(244, 63, 94, 0.16)',
        badgeBorder: 'rgba(244, 63, 94, 0.45)',
        badgeColor: themeColors.accentRose,
        icon: '🔴'
      };
    }

    if (paceDelta > 3 || hasOverPocket || hasWarnPocket || projectedEndBalance < 0) {
      return {
        label: 'Vigilance',
        badgeBg: 'rgba(197, 161, 77, 0.16)',
        badgeBorder: 'rgba(197, 161, 77, 0.45)',
        badgeColor: themeColors.accentAmber,
        icon: '🟡'
      };
    }

    return {
      label: 'Maîtrisé',
      badgeBg: 'rgba(16, 185, 129, 0.16)',
      badgeBorder: 'rgba(16, 185, 129, 0.45)',
      badgeColor: '#10B981',
      icon: '🟢'
    };
  }, [
    hasCalibration,
    remainingCycleBudget,
    budgetConsumedPct,
    timeElapsedPct,
    pocketAnalytics,
    projectedEndBalance,
    monthlyBudget,
    themeColors
  ]);

  // Alertes proactives de supervision
  const alerts = useMemo(() => {
    const list: { id: string; level: 'danger' | 'warn' | 'good'; icon: string; title: string; detail: string }[] = [];

    if (hasCalibration) {
      if (remainingCycleBudget < 0) {
        list.push({
          id: 'over-budget',
          level: 'danger',
          icon: '🚨',
          title: 'Budget mensuel dépassé',
          detail: `Dépassement de ${formatAmount(Math.abs(remainingCycleBudget), currency)} sur le cycle en cours.`
        });
      } else if (budgetConsumedPct - timeElapsedPct > 10) {
        list.push({
          id: 'fast-burn',
          level: 'warn',
          icon: '⚡',
          title: 'Rythme de dépense accéléré',
          detail: `${Math.round(budgetConsumedPct)}% du budget utilisé pour ${Math.round(timeElapsedPct)}% du cycle écoulé.`
        });
      }

      for (const p of pocketAnalytics) {
        if (p.allocatedCycle > 0 && p.consumptionRatio > 1) {
          list.push({
            id: `pocket-over-${p.id}`,
            level: 'danger',
            icon: p.icon,
            title: `Poche "${p.name}" dépassée`,
            detail: `${Math.round(p.consumptionRatio * 100)}% consommé (+${formatAmount(p.spent - p.allocatedCycle, currency)} au-dessus du quota).`
          });
        } else if (p.allocatedCycle > 0 && p.consumptionRatio >= 0.85) {
          list.push({
            id: `pocket-warn-${p.id}`,
            level: 'warn',
            icon: p.icon,
            title: `Poche "${p.name}" proche du plafond`,
            detail: `${Math.round(p.consumptionRatio * 100)}% consommé — il reste ${formatAmount(p.remaining, currency)}.`
          });
        }
      }

      if (list.length === 0) {
        list.push({
          id: 'all-good',
          level: 'good',
          icon: '✅',
          title: 'Trajectoire budgétaire saine',
          detail:
            projectedEndBalance >= 0
              ? `À ce rythme, vous terminez le cycle avec +${formatAmount(projectedEndBalance, currency)} d'excédent.`
              : `Votre rythme actuel reste sous contrôle (${formatAmount(dailyBudgetRemainingAllowance, currency)}/j disponible).`
        });
      }
    }

    return list;
  }, [
    hasCalibration,
    remainingCycleBudget,
    budgetConsumedPct,
    timeElapsedPct,
    pocketAnalytics,
    projectedEndBalance,
    dailyBudgetRemainingAllowance,
    currency
  ]);

  // Top 3 des plus grosses dépenses de la période
  const topExpenses = useMemo(() => {
    return [...periodExpenses].sort((a, b) => b.amount - a.amount).slice(0, 3);
  }, [periodExpenses]);

  // Préparation SVG Bar Chart (7 jours)
  const chartWidth = 300;
  const chartHeight = 128;
  const chartTopPad = 20;
  const chartBottomPad = 8;
  const plotHeight = chartHeight - chartTopPad - chartBottomPad;
  const maxBarValue = Math.max(
    dailyBudgetTarget * 1.25,
    ...last7DaysBars.map(b => b.amount),
    10
  );
  const targetLineY =
    dailyBudgetTarget > 0
      ? chartTopPad + plotHeight - (dailyBudgetTarget / maxBarValue) * plotHeight
      : null;

  // Préparation SVG Donut Chart (répartition par poche)
  const donutSize = 140;
  const donutStroke = 20;
  const donutRadius = (donutSize - donutStroke) / 2;
  const donutCircumference = 2 * Math.PI * donutRadius;

  const donutSegments = useMemo(() => {
    const active = pocketAnalytics.filter(p => p.spent > 0);
    let cumulative = 0;
    return active.map(p => {
      const ratio = spentInPeriod > 0 ? p.spent / spentInPeriod : 0;
      const strokeLength = ratio * donutCircumference;
      const offset = -cumulative * donutCircumference;
      cumulative += ratio;
      return {
        ...p,
        strokeLength,
        offset
      };
    });
  }, [pocketAnalytics, spentInPeriod, donutCircumference]);

  const activeBar = selectedBarIndex !== null ? last7DaysBars[selectedBarIndex] : null;

  // Données de la courbe 3 séries (7 derniers jours cumulés) : Gains, Dépenses & Gap Engagement (Charges + Épargne)
  const engagementCurveData = useMemo(() => {
    const totalEngagementMonth = Math.max(0, fixedCharges + sanctuarySavings);
    const divisor = RavFormulas.getMonthlyToCycleDivisor(payFrequency, workingDaysPerMonth);
    const engagementPerCycleUnit = totalEngagementMonth / divisor;
    const dailyEngagementPace =
      payFrequency === 'DAILY'
        ? engagementPerCycleUnit
        : totalEngagementMonth / 30;

    // Gains quotidiens réels (mode DAILY) ou cadence de revenu sur le cycle (autres modes)
    const dailyIncomesMap: Record<string, number> = {};
    dailyIncomes.forEach(item => {
      dailyIncomesMap[item.date] = (dailyIncomesMap[item.date] || 0) + item.amount;
    });

    const dailyIncomePace =
      payFrequency === 'DAILY'
        ? 0
        : cycleMetrics.totalDays > 0
          ? netIncome / cycleMetrics.totalDays
          : 0;

    let cumGains = 0;
    let cumExpenses = 0;
    let cumEngagement = 0;

    const points = last7DaysBars.map((bar) => {
      const dayGain =
        payFrequency === 'DAILY'
          ? (dailyIncomesMap[bar.dateStr] || 0)
          : dailyIncomePace;
      cumGains += dayGain;
      cumExpenses += bar.amount;
      cumEngagement += dailyEngagementPace;

      // Gap à combler = ce qui manque encore (après dépenses) pour couvrir l'engagement cumulé Charges + Épargne
      const netSurplus = Math.max(0, cumGains - cumExpenses);
      const gap = Math.max(0, cumEngagement - netSurplus);

      return {
        dateStr: bar.dateStr,
        shortLabel: bar.shortLabel,
        fullLabel: bar.fullLabel,
        isToday: bar.isToday,
        cumGains: Number(cumGains.toFixed(2)),
        cumExpenses: Number(cumExpenses.toFixed(2)),
        cumEngagement: Number(cumEngagement.toFixed(2)),
        gap: Number(gap.toFixed(2))
      };
    });

    // Calcul du Gap Engagement global sur le mois en cours (Charges fixes + Épargne)
    let coveredMonth = 0;
    if (payFrequency === 'DAILY') {
      const now = new Date();
      const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-`;
      const monthGainsByDate: Record<string, number> = {};
      dailyIncomes.forEach(item => {
        if (item.date.startsWith(monthPrefix)) {
          monthGainsByDate[item.date] = (monthGainsByDate[item.date] || 0) + item.amount;
        }
      });
      Object.values(monthGainsByDate).forEach(daySum => {
        if (daySum > 0) {
          coveredMonth += Math.min(daySum, engagementPerCycleUnit);
        }
      });
      coveredMonth = Math.min(totalEngagementMonth, coveredMonth);
    } else if (payFrequency === 'WEEKLY') {
      const weeksElapsed = Math.min(4, Math.max(1, Math.ceil(new Date().getDate() / 7)));
      coveredMonth = Math.min(totalEngagementMonth, weeksElapsed * engagementPerCycleUnit);
    } else if (payFrequency === 'BIWEEKLY' || payFrequency === 'SEMI_MONTHLY') {
      const halvesElapsed = new Date().getDate() > 15 ? 2 : 1;
      coveredMonth = Math.min(totalEngagementMonth, halvesElapsed * engagementPerCycleUnit);
    } else {
      coveredMonth = Math.min(totalEngagementMonth, Math.max(0, netIncome));
    }

    const monthlyGap = Math.max(0, Number((totalEngagementMonth - coveredMonth).toFixed(2)));
    const totalGains7d = points.length > 0 ? points[points.length - 1].cumGains : 0;
    const totalExpenses7d = points.length > 0 ? points[points.length - 1].cumExpenses : 0;
    const currentGap7d = points.length > 0 ? points[points.length - 1].gap : 0;

    return {
      points,
      totalEngagementMonth,
      coveredMonth: Number(coveredMonth.toFixed(2)),
      monthlyGap,
      totalGains7d,
      totalExpenses7d,
      currentGap7d
    };
  }, [
    fixedCharges,
    sanctuarySavings,
    payFrequency,
    workingDaysPerMonth,
    dailyIncomes,
    netIncome,
    cycleMetrics.totalDays,
    last7DaysBars
  ]);

  // Géométrie SVG de la courbe Gains / Dépenses / Gap
  const curveW = 300;
  const curveH = 144;
  const curvePadL = 36;
  const curvePadR = 12;
  const curvePadT = 14;
  const curvePadB = 12;
  const curvePlotW = curveW - curvePadL - curvePadR;
  const curvePlotH = curveH - curvePadT - curvePadB;
  const curveMaxVal = Math.max(
    10,
    ...engagementCurveData.points.flatMap(pt => [pt.cumGains, pt.cumExpenses, pt.gap, pt.cumEngagement])
  );

  const getCurveX = (idx: number) =>
    curvePadL + (idx / Math.max(1, engagementCurveData.points.length - 1)) * curvePlotW;
  const getCurveY = (val: number) =>
    curvePadT + curvePlotH - (Math.max(0, val) / curveMaxVal) * curvePlotH;

  const gainsPolyline = engagementCurveData.points.map((pt, i) => `${getCurveX(i)},${getCurveY(pt.cumGains)}`).join(' ');
  const expensesPolyline = engagementCurveData.points.map((pt, i) => `${getCurveX(i)},${getCurveY(pt.cumExpenses)}`).join(' ');
  const gapPolyline = engagementCurveData.points.map((pt, i) => `${getCurveX(i)},${getCurveY(pt.gap)}`).join(' ');
  const engagementPolyline = engagementCurveData.points.map((pt, i) => `${getCurveX(i)},${getCurveY(pt.cumEngagement)}`).join(' ');
  const gainsAreaPoints = `${curvePadL},${curvePadT + curvePlotH} ${gainsPolyline} ${getCurveX(engagementCurveData.points.length - 1)},${curvePadT + curvePlotH}`;

  const activeCurvePoint =
    selectedCurveIndex !== null ? engagementCurveData.points[selectedCurveIndex] : null;

  // Segments de répartition du Revenu Net
  const incomeFixedPct = netIncome > 0 ? Math.min(100, (fixedCharges / netIncome) * 100) : 0;
  const incomeSavingsPct = netIncome > 0 ? Math.min(100 - incomeFixedPct, (sanctuarySavings / netIncome) * 100) : 0;
  const incomeBudgetPct = Math.max(0, 100 - incomeFixedPct - incomeSavingsPct);

  const periodLabels: Record<PeriodFilter, string> = {
    CYCLE: 'Cycle en cours',
    '7D': '7 jours',
    '30D': '30 jours',
    ALL: 'Tout'
  };

  const progressColor =
    budgetConsumedPct > 100
      ? themeColors.accentRose
      : budgetConsumedPct > timeElapsedPct + 10
        ? themeColors.accentAmber
        : themeColors.accentEmerald;

  const handleExport = async (format: 'PDF' | 'WORD') => {
    try {
      Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
    } catch {}

    const payload = {
      userName: currentUser?.username ? `@${currentUser.username}` : (currentUser?.email || 'Utilisateur'),
      currency,
      periodLabel: periodLabels[period],
      cycleBudget: monthlyBudget,
      totalSpent: spentInPeriod,
      totalGains: engagementCurveData.totalGains7d,
      fixedChargesCovered: payFrequency === 'MONTHLY'
        ? fixedCharges
        : (monthlyProvisionProgress?.coveredAmount || 0),
      fixedChargesTarget: fixedCharges,
      savingsCovered: payFrequency === 'MONTHLY'
        ? sanctuarySavings
        : (monthlySavingsProgress?.coveredAmount || 0),
      savingsTarget: sanctuarySavings,
      expenses: periodExpenses
    };

    try {
      const msg = format === 'PDF'
        ? await exportReportAsPdf(payload)
        : await exportReportAsWord(payload);
      setExportToast(msg);
      setTimeout(() => setExportToast(null), 3500);
    } catch (e) {
      setExportToast('Impossible de générer l’export pour le moment.');
      setTimeout(() => setExportToast(null), 3000);
    }
  };

  if (!isPro) {
    return (
      <ProGateCard
        icon="📈"
        title="Tableau de Bord Avancé & Exports"
        subtitle="Pilotez votre santé financière avec des courbes détaillées, le suivi de couverture de vos engagements mensuels et vos bilans PDF / Word."
        highlights={[
          'Courbe interactive Gains, Dépenses & Gap d’engagement',
          'Suivi mensuel de la Part Loyer & Factures et de la Part Épargne',
          'Graphique 7 jours, répartition par poche/libellé & alertes',
          'Exports instantanés de vos bilans en PDF et Word'
        ]}
        onUnlockPress={() => onOpenProModal?.()}
        onBackToDashboard={() => onNavigate?.('DASH')}
      />
    );
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: themeColors.bgDeep }]}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={themeColors.accentCyan} />
        }
      >
        {/* 1. En-tête + Badge de santé */}
        <View style={styles.headerRow}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={[styles.eyebrow, { color: themeColors.accentAmber }]}>
              SUPERVISION FINANCIÈRE
            </Text>
            <Text style={[styles.title, { color: themeColors.textPrimary }]}>
              Tableau de Bord
            </Text>
            <Text style={[styles.subtitle, { color: themeColors.textSecondary }]}>
              Pilotage du budget & contrôle des dépenses
            </Text>
          </View>

          <View
            style={[
              styles.healthPill,
              {
                backgroundColor: healthStatus.badgeBg,
                borderColor: healthStatus.badgeBorder
              }
            ]}
          >
            <Text style={styles.healthPillIcon}>{healthStatus.icon}</Text>
            <Text style={[styles.healthPillText, { color: healthStatus.badgeColor }]}>
              {healthStatus.label}
            </Text>
          </View>
        </View>

        {/* 2. Sélecteur de période */}
        <View style={styles.periodRow}>
          {(['CYCLE', '7D', '30D', 'ALL'] as PeriodFilter[]).map(pKey => {
            const active = period === pKey;
            return (
              <TouchableOpacity
                key={pKey}
                style={[
                  styles.periodPill,
                  {
                    backgroundColor: active
                      ? themeColors.accentEmerald
                      : themeColors.bgCard,
                    borderColor: active
                      ? themeColors.accentEmerald
                      : themeColors.borderSubtle
                  }
                ]}
                onPress={() => handleSelectPeriod(pKey)}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.periodPillText,
                    { color: active ? '#FFFFFF' : themeColors.textSecondary }
                  ]}
                >
                  {periodLabels[pKey]}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* 2b. Exports PDF & Word (Budgéo Pro) */}
        <View style={styles.exportRow}>
          <TouchableOpacity
            style={[styles.exportBtn, { backgroundColor: themeColors.bgCard, borderColor: 'rgba(197, 161, 77, 0.4)' }]}
            onPress={() => handleExport('PDF')}
            activeOpacity={0.8}
          >
            <Text style={[styles.exportBtnText, { color: themeColors.textPrimary }]}>📑 Export PDF</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.exportBtn, { backgroundColor: themeColors.bgCard, borderColor: 'rgba(56, 189, 248, 0.4)' }]}
            onPress={() => handleExport('WORD')}
            activeOpacity={0.8}
          >
            <Text style={[styles.exportBtnText, { color: themeColors.textPrimary }]}>📄 Export Word</Text>
          </TouchableOpacity>
        </View>

        {exportToast ? (
          <View style={styles.exportToastBox}>
            <Text style={styles.exportToastText}>{exportToast}</Text>
          </View>
        ) : null}

        {/* 3. Bannière si budget non calibré */}
        {!hasCalibration ? (
          <View
            style={[
              styles.calloutCard,
              {
                backgroundColor: isDark
                  ? 'rgba(197, 161, 77, 0.12)'
                  : 'rgba(197, 161, 77, 0.15)',
                borderColor: themeColors.accentAmber
              }
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.calloutTitle, { color: themeColors.textPrimary }]}>
                ⚙️ Budget mensuel non encore calibré
              </Text>
              <Text style={[styles.calloutSub, { color: themeColors.textSecondary }]}>
                Renseignez vos revenus, charges fixes et épargne pour activer les jauges, projections et alertes de dépassement.
              </Text>
            </View>
            {onNavigate ? (
              <TouchableOpacity
                style={[styles.calloutBtn, { backgroundColor: themeColors.accentEmerald }]}
                onPress={() => onNavigate('SETTINGS')}
                activeOpacity={0.85}
              >
                <Text style={styles.calloutBtnText}>⚖️ Calibrer mes Flux</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {/* 4. Carte Hero : Consommation Budgétaire vs Avancement du Cycle */}
        <View
          style={[
            styles.card,
            styles.heroCard,
            {
              backgroundColor: themeColors.bgCard,
              borderColor: themeColors.borderSubtle
            }
          ]}
        >
          <View style={styles.heroTopRow}>
            <View>
              <Text style={[styles.cardEyebrow, { color: themeColors.textMuted }]}>
                SOLDE BUDGET RESTANT (CYCLE)
              </Text>
              <Text
                style={[
                  styles.heroMainAmount,
                  {
                    color:
                      remainingCycleBudget < 0
                        ? themeColors.accentRose
                        : themeColors.textPrimary
                  }
                ]}
              >
                {formatAmount(remainingCycleBudget, currency)}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[styles.cardEyebrow, { color: themeColors.textMuted }]}>
                {cycleBudgetLabelMap[payFrequency]}
              </Text>
              <Text style={[styles.heroSecondaryVal, { color: themeColors.accentCyan }]}>
                {formatAmount(monthlyBudget, currency)}
              </Text>
              <Text style={[styles.heroMiniSub, { color: themeColors.textSecondary }]}>
                Dépensé : {formatAmount(spentInCycle, currency)}
              </Text>
            </View>
          </View>

          {/* Double barre comparative Budget vs Temps */}
          <View style={styles.comparisonBlock}>
            <View style={styles.barHeaderRow}>
              <Text style={[styles.barLabel, { color: themeColors.textSecondary }]}>
                Budget consommé
              </Text>
              <Text style={[styles.barPct, { color: progressColor }]}>
                {Math.round(budgetConsumedPct)}%
              </Text>
            </View>
            <View
              style={[
                styles.progressTrack,
                { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(7,33,82,0.08)' }
              ]}
            >
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.min(100, Math.max(0, budgetConsumedPct))}%`,
                    backgroundColor: progressColor
                  }
                ]}
              />
            </View>

            <View style={[styles.barHeaderRow, { marginTop: 10 }]}>
              <Text style={[styles.barLabel, { color: themeColors.textSecondary }]}>
                Avancement du cycle (Jour {cycleMetrics.elapsedDays}/{cycleMetrics.totalDays})
              </Text>
              <Text style={[styles.barPct, { color: themeColors.accentCyan }]}>
                {Math.round(timeElapsedPct)}% • {cycleMetrics.remainingDays}j restants
              </Text>
            </View>
            <View
              style={[
                styles.progressTrack,
                { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(7,33,82,0.08)' }
              ]}
            >
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.min(100, Math.max(0, timeElapsedPct))}%`,
                    backgroundColor: themeColors.accentCyan
                  }
                ]}
              />
            </View>
          </View>

          {/* Grille 2x2 KPIs */}
          <View style={styles.kpiGrid}>
            <View
              style={[
                styles.kpiBox,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                  borderColor: themeColors.borderSubtle
                }
              ]}
            >
              <Text style={[styles.kpiLabel, { color: themeColors.textMuted }]}>
                MOYENNE / JOUR
              </Text>
              <Text style={[styles.kpiVal, { color: themeColors.textPrimary }]}>
                {formatAmount(avgDailySpentCycle, currency)}
              </Text>
              <Text style={[styles.kpiHint, { color: themeColors.textSecondary }]}>
                Cible : {formatAmount(dailyBudgetTarget, currency)}/j
              </Text>
            </View>

            <View
              style={[
                styles.kpiBox,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                  borderColor: themeColors.borderSubtle
                }
              ]}
            >
              <Text style={[styles.kpiLabel, { color: themeColors.textMuted }]}>
                PROJECTION FIN CYCLE
              </Text>
              <Text
                style={[
                  styles.kpiVal,
                  {
                    color: !hasCalibration
                      ? themeColors.textMuted
                      : projectedEndBalance >= 0
                        ? '#10B981'
                        : themeColors.accentRose
                  }
                ]}
              >
                {hasCalibration
                  ? `${projectedEndBalance >= 0 ? '+' : ''}${formatAmount(projectedEndBalance, currency)}`
                  : '—'}
              </Text>
              <Text style={[styles.kpiHint, { color: themeColors.textSecondary }]}>
                {projectedEndBalance >= 0 ? 'Excédent estimé' : 'Déficit estimé'}
              </Text>
            </View>

            <View
              style={[
                styles.kpiBox,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                  borderColor: themeColors.borderSubtle
                }
              ]}
            >
              <Text style={[styles.kpiLabel, { color: themeColors.textMuted }]}>
                OPÉRATIONS ({periodLabels[period].toUpperCase()})
              </Text>
              <Text style={[styles.kpiVal, { color: themeColors.textPrimary }]}>
                {periodExpenses.length}
              </Text>
              <Text style={[styles.kpiHint, { color: themeColors.textSecondary }]}>
                Ticket moy. : {formatAmount(avgTicket, currency)}
              </Text>
            </View>

            <View
              style={[
                styles.kpiBox,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                  borderColor: themeColors.borderSubtle
                }
              ]}
            >
              <Text style={[styles.kpiLabel, { color: themeColors.textMuted }]}>
                JOURS SANS DÉPENSE
              </Text>
              <Text style={[styles.kpiVal, { color: themeColors.accentAmber }]}>
                {noSpendDays} j
              </Text>
              <Text style={[styles.kpiHint, { color: themeColors.textSecondary }]}>
                Sur {cycleMetrics.elapsedDays} j écoulés
              </Text>
            </View>
          </View>
        </View>

        {/* 5. Provision Charges Fixes du Mois (pour profils Jour / Semaine / Quinzaine) */}
        {monthlyProvisionProgress ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: themeColors.bgCard,
                borderColor: themeColors.borderSubtle
              }
            ]}
          >
            <View style={styles.sectionHeaderRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={[styles.sectionTitle, { color: themeColors.textPrimary }]}>
                  🛡️ Part Loyer & Factures du Mois
                </Text>
                <Text style={[styles.sectionSub, { color: themeColors.textSecondary }]}>
                  {monthlyProvisionProgress.subtitle}
                </Text>
              </View>
              <Text style={[styles.sectionRightVal, { color: themeColors.accentAmber }]}>
                {monthlyProvisionProgress.pct}%
              </Text>
            </View>

            <View
              style={[
                styles.progressTrack,
                { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(7,33,82,0.08)', marginBottom: 8 }
              ]}
            >
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${monthlyProvisionProgress.pct}%`,
                    backgroundColor: themeColors.accentAmber
                  }
                ]}
              />
            </View>

            <View style={styles.barHeaderRow}>
              <Text style={[styles.barLabel, { color: themeColors.textSecondary }]}>
                Sécurisé : {formatAmount(monthlyProvisionProgress.coveredAmount, currency)}
              </Text>
              <Text style={[styles.barLabel, { color: themeColors.textMuted }]}>
                Objectif loyer/factures : {formatAmount(monthlyProvisionProgress.targetAmount, currency)}
              </Text>
            </View>
          </View>
        ) : null}

        {/* 5a-bis. Part Épargne du Mois (pour profils Jour / Semaine / Quinzaine) */}
        {monthlySavingsProgress ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: themeColors.bgCard,
                borderColor: themeColors.borderSubtle
              }
            ]}
          >
            <View style={styles.sectionHeaderRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={[styles.sectionTitle, { color: themeColors.textPrimary }]}>
                  ✨ Part Épargne du Mois
                </Text>
                <Text style={[styles.sectionSub, { color: themeColors.textSecondary }]}>
                  {monthlySavingsProgress.subtitle}
                </Text>
              </View>
              <Text style={[styles.sectionRightVal, { color: '#10B981' }]}>
                {monthlySavingsProgress.pct}%
              </Text>
            </View>

            <View
              style={[
                styles.progressTrack,
                { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(7,33,82,0.08)', marginBottom: 8 }
              ]}
            >
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${monthlySavingsProgress.pct}%`,
                    backgroundColor: '#10B981'
                  }
                ]}
              />
            </View>

            <View style={styles.barHeaderRow}>
              <Text style={[styles.barLabel, { color: themeColors.textSecondary }]}>
                Épargné : {formatAmount(monthlySavingsProgress.coveredAmount, currency)}
              </Text>
              <Text style={[styles.barLabel, { color: themeColors.textMuted }]}>
                Objectif épargne : {formatAmount(monthlySavingsProgress.targetAmount, currency)}
              </Text>
            </View>
          </View>
        ) : null}

        {/* 5b. Structure du Revenu (par cycle) */}
        {netIncome > 0 && payFrequency === 'MONTHLY' ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: themeColors.bgCard,
                borderColor: themeColors.borderSubtle
              }
            ]}
          >
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionTitle, { color: themeColors.textPrimary }]}>
                🏛️ Structure du Revenu Net
              </Text>
              <Text style={[styles.sectionRightVal, { color: themeColors.textPrimary }]}>
                {formatAmount(netIncome, currency)}
              </Text>
            </View>

            {/* Barre segmentée */}
            <View style={styles.stackedBar}>
              {incomeFixedPct > 0 ? (
                <View
                  style={[
                    styles.stackedSegment,
                    { width: `${incomeFixedPct}%`, backgroundColor: '#64748B' }
                  ]}
                />
              ) : null}
              {incomeSavingsPct > 0 ? (
                <View
                  style={[
                    styles.stackedSegment,
                    { width: `${incomeSavingsPct}%`, backgroundColor: themeColors.accentAmber }
                  ]}
                />
              ) : null}
              {incomeBudgetPct > 0 ? (
                <View
                  style={[
                    styles.stackedSegment,
                    { width: `${incomeBudgetPct}%`, backgroundColor: themeColors.accentEmerald }
                  ]}
                />
              ) : null}
            </View>

            {/* Légende */}
            <View style={styles.structureLegend}>
              <View style={styles.legendCol}>
                <View style={styles.legendDotRow}>
                  <View style={[styles.dot, { backgroundColor: '#64748B' }]} />
                  <Text style={[styles.legendLabel, { color: themeColors.textSecondary }]}>
                    Charges ({Math.round(incomeFixedPct)}%)
                  </Text>
                </View>
                <Text style={[styles.legendVal, { color: themeColors.textPrimary }]}>
                  {formatAmount(fixedCharges, currency)}
                </Text>
              </View>

              <View style={styles.legendCol}>
                <View style={styles.legendDotRow}>
                  <View style={[styles.dot, { backgroundColor: themeColors.accentAmber }]} />
                  <Text style={[styles.legendLabel, { color: themeColors.textSecondary }]}>
                    Épargne ({Math.round(incomeSavingsPct)}%)
                  </Text>
                </View>
                <Text style={[styles.legendVal, { color: themeColors.accentAmber }]}>
                  {formatAmount(sanctuarySavings, currency)}
                </Text>
              </View>

              <View style={styles.legendCol}>
                <View style={styles.legendDotRow}>
                  <View style={[styles.dot, { backgroundColor: themeColors.accentEmerald }]} />
                  <Text style={[styles.legendLabel, { color: themeColors.textSecondary }]}>
                    Budget ({Math.round(incomeBudgetPct)}%)
                  </Text>
                </View>
                <Text style={[styles.legendVal, { color: themeColors.accentCyan }]}>
                  {formatAmount(monthlyBudget, currency)}
                </Text>
              </View>
            </View>
          </View>
        ) : null}

        {/* 5c. Courbe Gains, Dépenses & Gap d'Engagement (Charges + Épargne) */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: themeColors.bgCard,
              borderColor: themeColors.borderSubtle
            }
          ]}
        >
          <View style={styles.sectionHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sectionTitle, { color: themeColors.textPrimary }]}>
                📈 Gains, Dépenses & Gap Engagement
              </Text>
              <Text style={[styles.sectionSub, { color: themeColors.textSecondary }]}>
                Évolution cumulée (7j) face aux charges + épargne
              </Text>
            </View>
          </View>

          {/* Légende des 3 courbes */}
          <View style={styles.curveLegendRow}>
            <View style={styles.legendDotRow}>
              <View style={[styles.dot, { backgroundColor: '#10B981' }]} />
              <Text style={[styles.curveLegendText, { color: themeColors.textSecondary }]}>Gains</Text>
            </View>
            <View style={styles.legendDotRow}>
              <View style={[styles.dot, { backgroundColor: themeColors.accentRose }]} />
              <Text style={[styles.curveLegendText, { color: themeColors.textSecondary }]}>Dépenses</Text>
            </View>
            <View style={styles.legendDotRow}>
              <View style={[styles.dot, { backgroundColor: themeColors.accentAmber }]} />
              <Text style={[styles.curveLegendText, { color: themeColors.textSecondary }]}>Gap Engagement</Text>
            </View>
          </View>

          <View style={styles.svgWrap}>
            <Svg width={curveW} height={curveH} viewBox={`0 0 ${curveW} ${curveH}`}>
              {/* Grille horizontale + repères d'échelle */}
              {[0, 0.5, 1].map(step => {
                const y = curvePadT + curvePlotH * (1 - step);
                const val = curveMaxVal * step;
                const labelVal = val >= 1000 ? `${(val / 1000).toFixed(val >= 10000 ? 0 : 1)}k` : `${Math.round(val)}`;
                return (
                  <G key={step}>
                    <Line
                      x1={curvePadL}
                      y1={y}
                      x2={curveW - curvePadR}
                      y2={y}
                      stroke={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(7,33,82,0.08)'}
                      strokeWidth={1}
                    />
                    <SvgText
                      x={curvePadL - 5}
                      y={y + 3}
                      fontSize="8.5"
                      fill={themeColors.textMuted}
                      textAnchor="end"
                    >
                      {labelVal}
                    </SvgText>
                  </G>
                );
              })}

              {/* Aire douce sous la courbe des gains */}
              <Polygon points={gainsAreaPoints} fill="rgba(16, 185, 129, 0.12)" />

              {/* Repère pointillé discret de l'objectif Engagement cumulé (Charges + Épargne) */}
              {engagementCurveData.totalEngagementMonth > 0 ? (
                <Polyline
                  points={engagementPolyline}
                  fill="none"
                  stroke={isDark ? 'rgba(197, 161, 77, 0.35)' : 'rgba(197, 161, 77, 0.5)'}
                  strokeWidth={1.2}
                  strokeDasharray="3,3"
                />
              ) : null}

              {/* Ligne verticale sur le jour sélectionné */}
              {selectedCurveIndex !== null ? (
                <Line
                  x1={getCurveX(selectedCurveIndex)}
                  y1={curvePadT}
                  x2={getCurveX(selectedCurveIndex)}
                  y2={curvePadT + curvePlotH}
                  stroke={themeColors.accentCyan}
                  strokeWidth={1}
                  strokeDasharray="3,3"
                />
              ) : null}

              {/* Courbe 1 : Gap Engagement (Doré Budgéo) */}
              <Polyline
                points={gapPolyline}
                fill="none"
                stroke={themeColors.accentAmber}
                strokeWidth={2.2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />

              {/* Courbe 2 : Dépenses cumulées (Rouge/Rose) */}
              <Polyline
                points={expensesPolyline}
                fill="none"
                stroke={themeColors.accentRose}
                strokeWidth={2.2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />

              {/* Courbe 3 : Gains cumulés (Vert Émeraude) */}
              <Polyline
                points={gainsPolyline}
                fill="none"
                stroke="#10B981"
                strokeWidth={2.5}
                strokeLinejoin="round"
                strokeLinecap="round"
              />

              {/* Points sur les 3 courbes */}
              {engagementCurveData.points.map((pt, idx) => {
                const x = getCurveX(idx);
                const r = selectedCurveIndex === idx ? 4 : 2.5;
                return (
                  <G key={pt.dateStr}>
                    <Circle cx={x} cy={getCurveY(pt.gap)} r={r} fill={themeColors.accentAmber} />
                    <Circle cx={x} cy={getCurveY(pt.cumExpenses)} r={r} fill={themeColors.accentRose} />
                    <Circle cx={x} cy={getCurveY(pt.cumGains)} r={r} fill="#10B981" />
                  </G>
                );
              })}
            </Svg>

            {/* Axe X interactif par jour */}
            <View style={[styles.barTapRow, { maxWidth: curveW }]}>
              {engagementCurveData.points.map((pt, idx) => (
                <TouchableOpacity
                  key={pt.dateStr}
                  style={[
                    styles.barTapChip,
                    {
                      backgroundColor:
                        selectedCurveIndex === idx
                          ? themeColors.accentEmerald
                          : isDark
                            ? 'rgba(255,255,255,0.04)'
                            : '#F1F5F9',
                      borderColor:
                        selectedCurveIndex === idx
                          ? themeColors.accentEmerald
                          : themeColors.borderSubtle
                    }
                  ]}
                  onPress={() =>
                    setSelectedCurveIndex(prev => (prev === idx ? null : idx))
                  }
                >
                  <Text
                    style={[
                      styles.barTapChipText,
                      {
                        color:
                          selectedCurveIndex === idx
                            ? '#FFFFFF'
                            : themeColors.textSecondary
                      }
                    ]}
                  >
                    {pt.shortLabel}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Détail du jour sélectionné sur la courbe */}
          {activeCurvePoint ? (
            <View
              style={[
                styles.curveDetailBox,
                {
                  backgroundColor: isDark ? 'rgba(56,189,248,0.1)' : '#EFF6FF',
                  borderColor: themeColors.borderSubtle
                }
              ]}
            >
              <Text style={[styles.barDetailDate, { color: themeColors.textPrimary, marginBottom: 4 }]}>
                📅 Cumul au {activeCurvePoint.fullLabel}
              </Text>
              <View style={styles.curveDetailRow}>
                <Text style={[styles.curveDetailVal, { color: '#10B981' }]}>
                  Gains : {formatAmount(activeCurvePoint.cumGains, currency)}
                </Text>
                <Text style={[styles.curveDetailVal, { color: themeColors.accentRose }]}>
                  Dép. : {formatAmount(activeCurvePoint.cumExpenses, currency)}
                </Text>
                <Text style={[styles.curveDetailVal, { color: themeColors.accentAmber }]}>
                  Gap : {formatAmount(activeCurvePoint.gap, currency)}
                </Text>
              </View>
            </View>
          ) : null}

          {/* Synthèse 3 colonnes sous la courbe */}
          <View style={[styles.curveSummaryRow, { borderTopColor: themeColors.borderSubtle }]}>
            <View style={styles.curveSummaryCol}>
              <Text style={[styles.curveSummaryLabel, { color: themeColors.textMuted }]}>GAINS (7J)</Text>
              <Text style={[styles.curveSummaryVal, { color: '#10B981' }]}>
                {formatAmount(engagementCurveData.totalGains7d, currency)}
              </Text>
            </View>
            <View style={styles.curveSummaryCol}>
              <Text style={[styles.curveSummaryLabel, { color: themeColors.textMuted }]}>DÉPENSES (7J)</Text>
              <Text style={[styles.curveSummaryVal, { color: themeColors.accentRose }]}>
                {formatAmount(engagementCurveData.totalExpenses7d, currency)}
              </Text>
            </View>
            <View style={styles.curveSummaryCol}>
              <Text style={[styles.curveSummaryLabel, { color: themeColors.textMuted }]}>GAP MOIS</Text>
              <Text
                style={[
                  styles.curveSummaryVal,
                  { color: engagementCurveData.monthlyGap <= 0 ? '#10B981' : themeColors.accentAmber }
                ]}
              >
                {engagementCurveData.monthlyGap <= 0
                  ? '✅ Couvert'
                  : formatAmount(engagementCurveData.monthlyGap, currency)}
              </Text>
            </View>
          </View>
        </View>

        {/* 6. Graphique SVG : Évolution des dépenses sur 7 jours */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: themeColors.bgCard,
              borderColor: themeColors.borderSubtle
            }
          ]}
        >
          <View style={styles.sectionHeaderRow}>
            <View>
              <Text style={[styles.sectionTitle, { color: themeColors.textPrimary }]}>
                📊 Dépenses des 7 derniers jours
              </Text>
              <Text style={[styles.sectionSub, { color: themeColors.textSecondary }]}>
                Ligne dorée = cible quotidienne ({formatAmount(dailyBudgetTarget, currency)})
              </Text>
            </View>
          </View>

          <View style={styles.svgWrap}>
            <Svg width={chartWidth} height={chartHeight} viewBox={`0 0 ${chartWidth} ${chartHeight}`}>
              {/* Ligne de base */}
              <Line
                x1={6}
                y1={chartTopPad + plotHeight}
                x2={chartWidth - 6}
                y2={chartTopPad + plotHeight}
                stroke={isDark ? 'rgba(255,255,255,0.12)' : 'rgba(7,33,82,0.12)'}
                strokeWidth={1}
              />

              {/* Ligne cible journalière */}
              {targetLineY !== null ? (
                <Line
                  x1={6}
                  y1={targetLineY}
                  x2={chartWidth - 6}
                  y2={targetLineY}
                  stroke={themeColors.accentAmber}
                  strokeWidth={1.5}
                  strokeDasharray="4,4"
                />
              ) : null}

              {/* Barres */}
              {last7DaysBars.map((bar, idx) => {
                const slotW = (chartWidth - 12) / 7;
                const barW = 24;
                const x = 6 + idx * slotW + (slotW - barW) / 2;
                const rawH = (bar.amount / maxBarValue) * plotHeight;
                const h = bar.amount > 0 ? Math.max(5, rawH) : 3;
                const y = chartTopPad + plotHeight - h;

                const isOverTarget = dailyBudgetTarget > 0 && bar.amount > dailyBudgetTarget;
                const isSelected = selectedBarIndex === idx;

                const fill =
                  bar.amount === 0
                    ? isDark
                      ? 'rgba(255,255,255,0.12)'
                      : 'rgba(7,33,82,0.12)'
                    : isOverTarget
                      ? themeColors.accentRose
                      : bar.isToday
                        ? themeColors.accentCyan
                        : themeColors.accentEmerald;

                return (
                  <G key={bar.dateStr}>
                    <Rect
                      x={x}
                      y={y}
                      width={barW}
                      height={h}
                      rx={6}
                      fill={fill}
                      opacity={selectedBarIndex === null || isSelected ? 1 : 0.45}
                    />
                    {bar.amount > 0 ? (
                      <SvgText
                        x={x + barW / 2}
                        y={Math.max(12, y - 5)}
                        fontSize="9"
                        fontWeight="700"
                        fill={isOverTarget ? themeColors.accentRose : themeColors.textSecondary}
                        textAnchor="middle"
                      >
                        {bar.amount >= 1000
                          ? `${(bar.amount / 1000).toFixed(1)}k`
                          : Math.round(bar.amount)}
                      </SvgText>
                    ) : null}
                  </G>
                );
              })}
            </Svg>

            {/* Axe X interactif par jour */}
            <View style={[styles.barTapRow, { maxWidth: chartWidth }]}>
              {last7DaysBars.map((bar, idx) => (
                <TouchableOpacity
                  key={bar.dateStr}
                  style={[
                    styles.barTapChip,
                    {
                      backgroundColor:
                        selectedBarIndex === idx
                          ? themeColors.accentEmerald
                          : isDark
                            ? 'rgba(255,255,255,0.04)'
                            : '#F1F5F9',
                      borderColor:
                        selectedBarIndex === idx
                          ? themeColors.accentEmerald
                          : themeColors.borderSubtle
                    }
                  ]}
                  onPress={() =>
                    setSelectedBarIndex(prev => (prev === idx ? null : idx))
                  }
                >
                  <Text
                    style={[
                      styles.barTapChipText,
                      {
                        color:
                          selectedBarIndex === idx
                            ? '#FFFFFF'
                            : themeColors.textSecondary
                      }
                    ]}
                  >
                    {bar.shortLabel}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {activeBar ? (
            <View
              style={[
                styles.barDetailStrip,
                {
                  backgroundColor: isDark ? 'rgba(56,189,248,0.1)' : '#EFF6FF',
                  borderColor: themeColors.borderSubtle
                }
              ]}
            >
              <Text style={[styles.barDetailDate, { color: themeColors.textPrimary }]}>
                📅 {activeBar.fullLabel}
              </Text>
              <Text style={[styles.barDetailVal, { color: themeColors.accentCyan }]}>
                {formatAmount(activeBar.amount, currency)} ({activeBar.count} dépense{activeBar.count > 1 ? 's' : ''})
              </Text>
            </View>
          ) : null}
        </View>

        {/* 7. Répartition & Contrôle (par Poche ou par Libellé en mode Libre) */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: themeColors.bgCard,
              borderColor: themeColors.borderSubtle
            }
          ]}
        >
          <View style={styles.sectionHeaderRow}>
            <View>
              <Text style={[styles.sectionTitle, { color: themeColors.textPrimary }]}>
                {trackingMode === 'FREE' ? '🧾 Répartition par Libellé' : '🎯 Répartition & Quotas par Poche'}
              </Text>
              <Text style={[styles.sectionSub, { color: themeColors.textSecondary }]}>
                Période : {periodLabels[period]} {trackingMode === 'FREE' ? '• Mode saisie libre' : ''}
              </Text>
            </View>
          </View>

          {/* Donut + Légende rapide */}
          <View style={styles.donutSection}>
            <View style={styles.donutContainer}>
              <Svg width={donutSize} height={donutSize}>
                <Circle
                  cx={donutSize / 2}
                  cy={donutSize / 2}
                  r={donutRadius}
                  stroke={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(7,33,82,0.08)'}
                  strokeWidth={donutStroke}
                  fill="none"
                />
                {donutSegments.map(seg => (
                  <Circle
                    key={seg.id}
                    cx={donutSize / 2}
                    cy={donutSize / 2}
                    r={donutRadius}
                    stroke={seg.color}
                    strokeWidth={donutStroke}
                    strokeDasharray={`${seg.strokeLength} ${donutCircumference}`}
                    strokeDashoffset={seg.offset}
                    fill="none"
                    transform={`rotate(-90 ${donutSize / 2} ${donutSize / 2})`}
                  />
                ))}
              </Svg>
              <View style={styles.donutCenter}>
                <Text style={[styles.donutCenterLabel, { color: themeColors.textMuted }]}>
                  TOTAL
                </Text>
                <Text
                  style={[styles.donutCenterVal, { color: themeColors.textPrimary }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatAmount(spentInPeriod, currency)}
                </Text>
              </View>
            </View>

            <View style={styles.donutLegend}>
              {pocketAnalytics.slice(0, 5).map(p => (
                <View key={p.id} style={styles.donutLegendRow}>
                  <View style={[styles.dot, { backgroundColor: p.color }]} />
                  <Text
                    style={[styles.donutLegendName, { color: themeColors.textSecondary }]}
                    numberOfLines={1}
                  >
                    {trackingMode === 'FREE' ? p.name : `${p.icon} ${p.name}`}
                  </Text>
                  <Text style={[styles.donutLegendPct, { color: themeColors.textPrimary }]}>
                    {Math.round(p.shareOfTotalSpent * 100)}%
                  </Text>
                </View>
              ))}
            </View>
          </View>

          {/* Barres de contrôle détaillées par poche ou libellé */}
          <View style={styles.pocketList}>
            {pocketAnalytics.length === 0 ? (
              <View style={styles.emptyMini}>
                <Text style={[styles.emptyMiniText, { color: themeColors.textMuted }]}>
                  Aucune dépense enregistrée sur cette période.
                </Text>
              </View>
            ) : pocketAnalytics.map(p => {
              const isFreeRow = trackingMode === 'FREE' || p.id === 'FREE';
              const pct = isFreeRow
                ? Math.round(p.shareOfTotalSpent * 100)
                : Math.round(p.consumptionRatio * 100);
              const isOver = !isFreeRow && p.allocatedCycle > 0 && p.consumptionRatio > 1;
              const isWarn = !isFreeRow && !isOver && p.allocatedCycle > 0 && p.consumptionRatio >= 0.85;
              const barColor = isOver
                ? themeColors.accentRose
                : isWarn
                  ? themeColors.accentAmber
                  : p.color;

              return (
                <View
                  key={p.id}
                  style={[
                    styles.pocketRowCard,
                    {
                      backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                      borderColor: isOver
                        ? 'rgba(244,63,94,0.45)'
                        : themeColors.borderSubtle
                    }
                  ]}
                >
                  <View style={styles.pocketRowTop}>
                    <View style={styles.pocketTitleWrap}>
                      {!isFreeRow ? <Text style={styles.pocketEmoji}>{p.icon}</Text> : null}
                      <View style={{ flexShrink: 1 }}>
                        <Text
                          style={[styles.pocketName, { color: themeColors.textPrimary }]}
                          numberOfLines={1}
                        >
                          {p.name}
                        </Text>
                        <Text style={[styles.pocketSub, { color: themeColors.textMuted }]}>
                          {isFreeRow
                            ? `${p.count} opération${p.count > 1 ? 's' : ''}`
                            : `Quota ${Math.round(p.targetPercentage * 100)}% • ${p.count} op.`}
                        </Text>
                      </View>
                    </View>

                    <View style={{ alignItems: 'flex-end' }}>
                      <Text
                        style={[
                          styles.pocketSpentVal,
                          { color: isOver ? themeColors.accentRose : themeColors.textPrimary }
                        ]}
                      >
                        {formatAmount(p.spent, currency)}
                      </Text>
                      {!isFreeRow ? (
                        <Text style={[styles.pocketAllocVal, { color: themeColors.textMuted }]}>
                          / {formatAmount(p.allocatedCycle, currency)}
                        </Text>
                      ) : (
                        <Text style={[styles.pocketAllocVal, { color: themeColors.textMuted }]}>
                          {pct}% des dépenses
                        </Text>
                      )}
                    </View>
                  </View>

                  <View
                    style={[
                      styles.progressTrackSmall,
                      { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(7,33,82,0.08)' }
                    ]}
                  >
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${Math.min(100, Math.max(0, pct))}%`,
                          backgroundColor: barColor
                        }
                      ]}
                    />
                  </View>

                  <View style={styles.pocketFooterRow}>
                    <Text
                      style={[
                        styles.pocketStatusText,
                        {
                          color: isOver
                            ? themeColors.accentRose
                            : isWarn
                              ? themeColors.accentAmber
                              : themeColors.textSecondary
                        }
                      ]}
                    >
                      {isFreeRow
                        ? `Part du total dépensé (${periodLabels[period]})`
                        : isOver
                          ? `⚠️ Dépassé de ${formatAmount(p.spent - p.allocatedCycle, currency)}`
                          : hasCalibration
                            ? `Reste ${formatAmount(Math.max(0, p.remaining), currency)}`
                            : 'Dépensé sur la période'}
                    </Text>
                    {isFreeRow || hasCalibration ? (
                      <Text style={[styles.pocketPctBadge, { color: barColor }]}>
                        {pct}%
                      </Text>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </View>

        {/* 8. Centre d'Alertes & Vigilance */}
        {alerts.length > 0 ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: themeColors.bgCard,
                borderColor: themeColors.borderSubtle
              }
            ]}
          >
            <Text style={[styles.sectionTitle, { color: themeColors.textPrimary, marginBottom: 10 }]}>
              🔔 Alertes & Points de Vigilance
            </Text>

            {alerts.map(alert => {
              const accent =
                alert.level === 'danger'
                  ? themeColors.accentRose
                  : alert.level === 'warn'
                    ? themeColors.accentAmber
                    : '#10B981';
              const bg =
                alert.level === 'danger'
                  ? 'rgba(244, 63, 94, 0.1)'
                  : alert.level === 'warn'
                    ? 'rgba(197, 161, 77, 0.12)'
                    : 'rgba(16, 185, 129, 0.1)';

              return (
                <View
                  key={alert.id}
                  style={[
                    styles.alertRow,
                    { backgroundColor: bg, borderColor: accent }
                  ]}
                >
                  <Text style={styles.alertIcon}>{alert.icon}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.alertTitle, { color: themeColors.textPrimary }]}>
                      {alert.title}
                    </Text>
                    <Text style={[styles.alertDetail, { color: themeColors.textSecondary }]}>
                      {alert.detail}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}

        {/* 9. Top Dépenses de la période */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: themeColors.bgCard,
              borderColor: themeColors.borderSubtle
            }
          ]}
        >
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: themeColors.textPrimary }]}>
              🏆 Top Dépenses ({periodLabels[period]})
            </Text>
            {onNavigate ? (
              <TouchableOpacity onPress={() => onNavigate('HISTORY')}>
                <Text style={[styles.linkText, { color: themeColors.accentCyan }]}>
                  Tout voir →
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {topExpenses.length === 0 ? (
            <View style={styles.emptyMini}>
              <Text style={[styles.emptyMiniText, { color: themeColors.textMuted }]}>
                Aucune dépense enregistrée sur cette période.
              </Text>
            </View>
          ) : (
            topExpenses.map((exp, i) => {
              const p = pockets.find(pk => pk.id === resolvePocketId(exp));
              return (
                <View
                  key={exp.id}
                  style={[
                    styles.topExpRow,
                    { borderBottomColor: themeColors.borderSubtle },
                    i === topExpenses.length - 1 && { borderBottomWidth: 0, paddingBottom: 0 }
                  ]}
                >
                  <View style={styles.topExpLeft}>
                    <View
                      style={[
                        styles.rankBadge,
                        { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#EBF1FB' }
                      ]}
                    >
                      <Text style={[styles.rankText, { color: themeColors.accentAmber }]}>
                        #{i + 1}
                      </Text>
                    </View>
                    <View style={{ flexShrink: 1 }}>
                      <Text
                        style={[styles.topExpLabel, { color: themeColors.textPrimary }]}
                        numberOfLines={1}
                      >
                        {trackingMode === 'FREE'
                          ? (exp.label || 'Dépense libre')
                          : `${p?.icon || '💼'} ${exp.label || p?.name || 'Dépense'}`}
                      </Text>
                      <Text style={[styles.topExpDate, { color: themeColors.textMuted }]}>
                        {trackingMode === 'FREE' ? exp.date : `${exp.date} • ${p?.name || 'Budget'}`}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.topExpAmount, { color: themeColors.textPrimary }]}>
                    -{formatAmount(exp.amount, currency)}
                  </Text>
                </View>
              );
            })
          )}
        </View>

        {/* 10. Actions rapides de supervision */}
        {onNavigate ? (
          <View style={styles.quickActionsRow}>
            <TouchableOpacity
              style={[
                styles.quickActionBtn,
                {
                  backgroundColor: themeColors.bgCard,
                  borderColor: themeColors.borderSubtle
                }
              ]}
              onPress={() => onNavigate('SETTINGS')}
              activeOpacity={0.8}
            >
              <Text style={[styles.quickActionText, { color: themeColors.textPrimary }]}>
                ⚖️ Ajuster mon Budget
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.quickActionBtn,
                {
                  backgroundColor: themeColors.accentEmerald,
                  borderColor: themeColors.accentEmerald
                }
              ]}
              onPress={() => onNavigate('HISTORY')}
              activeOpacity={0.8}
            >
              <Text style={[styles.quickActionText, { color: '#FFFFFF' }]}>
                📜 Gérer les Dépenses
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.bgDeep
  },
  container: {
    padding: 18,
    paddingBottom: 28
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 2
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2
  },
  healthPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
    marginTop: 4
  },
  healthPillIcon: {
    fontSize: 10
  },
  healthPillText: {
    fontSize: 11,
    fontWeight: '800'
  },
  periodRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 14
  },
  periodPill: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center'
  },
  periodPillText: {
    fontSize: 11,
    fontWeight: '700'
  },
  calloutCard: {
    borderWidth: 1.5,
    borderRadius: 18,
    padding: 14,
    marginBottom: 14,
    gap: 10
  },
  calloutTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    marginBottom: 4
  },
  calloutSub: {
    fontSize: 12,
    lineHeight: 17
  },
  calloutBtn: {
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center'
  },
  calloutBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800'
  },
  card: {
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    marginBottom: 14
  },
  heroCard: {
    paddingTop: 16
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14
  },
  cardEyebrow: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginBottom: 3
  },
  heroMainAmount: {
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: -0.8
  },
  heroSecondaryVal: {
    fontSize: 16,
    fontWeight: '800'
  },
  heroMiniSub: {
    fontSize: 11,
    marginTop: 2
  },
  comparisonBlock: {
    marginBottom: 14
  },
  barHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 5
  },
  barLabel: {
    fontSize: 11.5,
    fontWeight: '600'
  },
  barPct: {
    fontSize: 11.5,
    fontWeight: '800'
  },
  progressTrack: {
    height: 8,
    borderRadius: 99,
    overflow: 'hidden'
  },
  progressTrackSmall: {
    height: 6,
    borderRadius: 99,
    overflow: 'hidden',
    marginVertical: 7
  },
  progressFill: {
    height: '100%',
    borderRadius: 99
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8
  },
  kpiBox: {
    width: '48.5%',
    borderRadius: 14,
    padding: 11,
    borderWidth: 1
  },
  kpiLabel: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
    marginBottom: 3
  },
  kpiVal: {
    fontSize: 15,
    fontWeight: '800'
  },
  kpiHint: {
    fontSize: 10.5,
    marginTop: 2
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10
  },
  sectionTitle: {
    fontSize: 14.5,
    fontWeight: '800'
  },
  sectionSub: {
    fontSize: 11,
    marginTop: 2
  },
  sectionRightVal: {
    fontSize: 14,
    fontWeight: '800'
  },
  stackedBar: {
    flexDirection: 'row',
    height: 12,
    borderRadius: 99,
    overflow: 'hidden',
    marginBottom: 12,
    gap: 2
  },
  stackedSegment: {
    height: '100%'
  },
  structureLegend: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6
  },
  legendCol: {
    flex: 1
  },
  legendDotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 2
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4
  },
  legendLabel: {
    fontSize: 10.5,
    fontWeight: '600'
  },
  legendVal: {
    fontSize: 12,
    fontWeight: '800'
  },
  svgWrap: {
    alignItems: 'center',
    width: '100%'
  },
  barTapRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    gap: 4,
    marginTop: 8
  },
  barTapChip: {
    flex: 1,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center'
  },
  barTapChipText: {
    fontSize: 10,
    fontWeight: '700'
  },
  barDetailStrip: {
    marginTop: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  barDetailDate: {
    fontSize: 11.5,
    fontWeight: '700'
  },
  barDetailVal: {
    fontSize: 12,
    fontWeight: '800'
  },
  donutSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 14
  },
  donutContainer: {
    width: 140,
    height: 140,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative'
  },
  donutCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12
  },
  donutCenterLabel: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6
  },
  donutCenterVal: {
    fontSize: 13.5,
    fontWeight: '900',
    marginTop: 2
  },
  donutLegend: {
    flex: 1,
    gap: 7
  },
  donutLegendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  donutLegendName: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '600'
  },
  donutLegendPct: {
    fontSize: 11.5,
    fontWeight: '800'
  },
  pocketList: {
    gap: 8
  },
  pocketRowCard: {
    borderRadius: 14,
    padding: 12,
    borderWidth: 1
  },
  pocketRowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  pocketTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    marginRight: 8
  },
  pocketEmoji: {
    fontSize: 18
  },
  pocketName: {
    fontSize: 13,
    fontWeight: '700'
  },
  pocketSub: {
    fontSize: 10.5,
    marginTop: 1
  },
  pocketSpentVal: {
    fontSize: 13.5,
    fontWeight: '800'
  },
  pocketAllocVal: {
    fontSize: 10.5
  },
  pocketFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  pocketStatusText: {
    fontSize: 11,
    fontWeight: '600'
  },
  pocketPctBadge: {
    fontSize: 11,
    fontWeight: '800'
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 11,
    borderRadius: 13,
    borderWidth: 1,
    marginBottom: 8
  },
  alertIcon: {
    fontSize: 16,
    marginTop: 1
  },
  alertTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    marginBottom: 2
  },
  alertDetail: {
    fontSize: 11.5,
    lineHeight: 16
  },
  linkText: {
    fontSize: 12,
    fontWeight: '700'
  },
  emptyMini: {
    paddingVertical: 14,
    alignItems: 'center'
  },
  emptyMiniText: {
    fontSize: 12
  },
  topExpRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 9,
    borderBottomWidth: 1
  },
  topExpLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    marginRight: 8
  },
  rankBadge: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center'
  },
  rankText: {
    fontSize: 11.5,
    fontWeight: '900'
  },
  topExpLabel: {
    fontSize: 13,
    fontWeight: '700'
  },
  topExpDate: {
    fontSize: 10.5,
    marginTop: 1
  },
  topExpAmount: {
    fontSize: 13.5,
    fontWeight: '800'
  },
  quickActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2
  },
  quickActionBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center'
  },
  quickActionText: {
    fontSize: 12.5,
    fontWeight: '800'
  },
  curveLegendRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    paddingHorizontal: 4
  },
  curveLegendText: {
    fontSize: 11,
    fontWeight: '700'
  },
  curveDetailBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1
  },
  curveDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6
  },
  curveDetailVal: {
    fontSize: 11,
    fontWeight: '800'
  },
  curveSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    gap: 6
  },
  curveSummaryCol: {
    flex: 1,
    alignItems: 'center'
  },
  curveSummaryLabel: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
    marginBottom: 2
  },
  curveSummaryVal: {
    fontSize: 12,
    fontWeight: '800'
  },
  exportRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12
  },
  exportBtn: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center'
  },
  exportBtnText: {
    fontSize: 12,
    fontWeight: '800'
  },
  exportToastBox: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderWidth: 1,
    borderColor: '#10B981',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 12
  },
  exportToastText: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center'
  }
});
