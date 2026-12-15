import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  SafeAreaView,
  AppState,
  RefreshControl,
  Modal,
  TextInput,
  Image
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { RavFormulas, RavPockets, RavNudges, DynamicPocketDefinition, PayFrequency, ExpenseRecord, DailyIncomeRecord } from '@rav/engine';
import { CircularGauge } from '../components/CircularGauge';
import { PocketCard } from '../components/PocketCard';
import { NumpadModal } from '../components/NumpadModal';
import { EveningRitualModal } from '../components/EveningRitualModal';
import { PocketsManagementModal } from '../components/PocketsManagementModal';
import { AiNudgeCard } from '../components/AiNudgeCard';
import { StorageService, TrackingMode, DailyClosureRecord } from '../services/storage';
import { ApiService } from '../services/api';
import { useTheme } from '../theme/ThemeContext';
import { colors } from '../theme/colors';
import { useKeyboardInset } from '../hooks/useKeyboardInset';

export const DashboardScreen: React.FC<{
  navigation?: any;
  currentUser?: any;
  isPro?: boolean;
  onOpenProModal?: () => void;
  onOpenSupervision?: () => void;
}> = ({ currentUser, isPro = false, onOpenProModal, onOpenSupervision }) => {
  const { colors: themeColors, isDark } = useTheme();
  const { bottomOffset, cardBottomPadding, maxModalHeight } = useKeyboardInset();
  const [modalVisible, setModalVisible] = useState(false);
  const [eveningVisible, setEveningVisible] = useState(false);
  const [pocketsModalVisible, setPocketsModalVisible] = useState(false);
  const [selectedPocketForExpense, setSelectedPocketForExpense] = useState<any>(null);
  const [dailyRav, setDailyRav] = useState(0);
  const [currency, setCurrency] = useState('€');
  const [userName, setUserName] = useState<string>(
    currentUser?.username ? `@${currentUser.username}` : (currentUser?.email ? currentUser.email.split('@')[0] : '')
  );
  const [spentToday, setSpentToday] = useState(0);
  const [spentTodayByPocket, setSpentTodayByPocket] = useState<Record<string, number>>({});
  const [todayExpenses, setTodayExpenses] = useState<ExpenseRecord[]>([]);
  const [recentLabels, setRecentLabels] = useState<string[]>([]);
  const [trackingMode, setTrackingMode] = useState<TrackingMode>('POCKETS');
  const [userPockets, setUserPockets] = useState<DynamicPocketDefinition[]>(RavPockets.getDefaultPockets());
  const [syncCount, setSyncCount] = useState(0);
  const [syncStatus, setSyncStatus] = useState<'IDLE' | 'SYNCING' | 'SYNCED' | 'OFFLINE'>('IDLE');
  const [payFrequency, setPayFrequency] = useState<PayFrequency>('MONTHLY');
  const [payDayOfMonth, setPayDayOfMonth] = useState(28);
  const [payDayOfWeek, setPayDayOfWeek] = useState(5);
  const [payAnchorDate, setPayAnchorDate] = useState<string | undefined>(undefined);
  const [workingDaysPerMonth, setWorkingDaysPerMonth] = useState(26);
  const [todayIncome, setTodayIncome] = useState(0);
  const [todayIncomeEntries, setTodayIncomeEntries] = useState<DailyIncomeRecord[]>([]);
  const [rolloverAmount, setRolloverAmount] = useState(0);
  const [todayFixedProvision, setTodayFixedProvision] = useState(0);
  const [todaySavingsProvision, setTodaySavingsProvision] = useState(0);
  const [incomeModalVisible, setIncomeModalVisible] = useState(false);
  const [incomeInputValue, setIncomeInputValue] = useState('');
  const [incomeNoteValue, setIncomeNoteValue] = useState('');
  const [weekendStrategy, setWeekendStrategy] = useState<'DYNAMIC_WEIGHT' | 'WEEKEND_PACK' | 'ROLLOVER'>('DYNAMIC_WEIGHT');
  const [isTodayClosed, setIsTodayClosed] = useState(false);
  const [autoClosureBanner, setAutoClosureBanner] = useState<string | null>(null);
  const [currentDateKey, setCurrentDateKey] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [refreshing, setRefreshing] = useState(false);
  const appStateRef = useRef(AppState.currentState);

  const isWeekendToday = [0, 6].includes(new Date().getDay());
  const metrics = RavFormulas.computeCycleMetricsForSchedule({
    payFrequency,
    payDayOfMonth,
    payDayOfWeek,
    payAnchorDate,
    workingDaysPerMonth
  });

  const distributedPockets = RavPockets.distributeDynamic(dailyRav, userPockets, spentTodayByPocket);
  const nudge = RavNudges.generateDynamicNudge({
    dailyRav,
    spentToday,
    currency
  });

  const formatLocalDate = (d: Date): string => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const runAutoClosureCheck = useCallback(async (params: {
    now: Date;
    todayStr: string;
    todayDailyRav: number;
    todayTotalSpent: number;
    localExpenses: ExpenseRecord[];
    hasCalibration: boolean;
    calibUpdatedDate?: string;
    currSymbol: string;
  }) => {
    const {
      now,
      todayStr,
      todayDailyRav,
      todayTotalSpent,
      localExpenses,
      hasCalibration,
      calibUpdatedDate,
      currSymbol
    } = params;

    const closures = await StorageService.getDailyClosures();
    const formatAmt = (val: number) =>
      currSymbol === 'FCFA' ? `${Math.round(Math.abs(val)).toLocaleString('fr-FR')} ${currSymbol}` : `${Math.abs(val).toFixed(2)} ${currSymbol}`;

    // 1. Rattrapage automatique de la veille (si l'app était fermée à 23h59 hier)
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const yesterdayStr = formatLocalDate(yesterday);
    const hadActivityYesterday =
      localExpenses.some(e => e.date === yesterdayStr) ||
      (hasCalibration && !!calibUpdatedDate && calibUpdatedDate <= yesterdayStr);

    if (hadActivityYesterday && !closures[yesterdayStr]) {
      const yesterdaySpent = localExpenses
        .filter(e => e.date === yesterdayStr)
        .reduce((s, e) => s + e.amount, 0);
      const estimatedYesterdayBudget = todayDailyRav;
      const diff = Number((estimatedYesterdayBudget - yesterdaySpent).toFixed(2));

      const catchupRecord: DailyClosureRecord = {
        date: yesterdayStr,
        allocatedDailyRav: estimatedYesterdayBudget,
        totalSpent: yesterdaySpent,
        surplusOrDeficit: diff,
        mode: 'AUTO_2359',
        closedAt: new Date(
          yesterday.getFullYear(),
          yesterday.getMonth(),
          yesterday.getDate(),
          23,
          59,
          0
        ).toISOString()
      };
      await StorageService.saveDailyClosure(catchupRecord);
      ApiService.syncPendingExpenses().catch(() => { });

      setAutoClosureBanner(
        diff >= 0
          ? `🌙 Journée du ${yesterdayStr} clôturée automatiquement à 23h59 (reliquat +${formatAmt(diff)} reporté).`
          : `🌙 Journée du ${yesterdayStr} clôturée automatiquement à 23h59 (écart de ${formatAmt(diff)} lissé).`
      );
    }

    // 2. Clôture automatique en direct à 23h59 (heure locale) si non déjà clôturée manuellement
    if (now.getHours() === 23 && now.getMinutes() >= 59 && !closures[todayStr]) {
      const diffToday = Number((todayDailyRav - todayTotalSpent).toFixed(2));
      const autoRecord: DailyClosureRecord = {
        date: todayStr,
        allocatedDailyRav: todayDailyRav,
        totalSpent: todayTotalSpent,
        surplusOrDeficit: diffToday,
        mode: 'AUTO_2359',
        closedAt: now.toISOString()
      };
      await StorageService.saveDailyClosure(autoRecord);
      ApiService.syncPendingExpenses().catch(() => { });
      setIsTodayClosed(true);
      setAutoClosureBanner(
        diffToday >= 0
          ? `🌙 Clôture automatique de 23h59 effectuée — Reliquat de +${formatAmt(diffToday)} reporté sur demain.`
          : `🌙 Clôture automatique de 23h59 effectuée — Écart de ${formatAmt(diffToday)} lissé automatiquement.`
      );
      return;
    }

    setIsTodayClosed(Boolean(closures[todayStr]));
  }, []);

  const refreshFinancialEngine = useCallback(async () => {
    // 1. Charger la calibration profil
    const calib = await StorageService.getProfileCalibration();
    const freq: PayFrequency = calib?.payFrequency || 'MONTHLY';
    const strategy = calib?.weekendStrategy || 'DYNAMIC_WEIGHT';
    const payDay = calib?.payDayOfMonth || 28;
    const dow = calib?.payDayOfWeek ?? 5;
    const anchor = calib?.payAnchorDate;
    const workDays = calib?.workingDaysPerMonth || 26;

    setPayFrequency(freq);
    setWeekendStrategy(strategy);
    setPayDayOfMonth(payDay);
    setPayDayOfWeek(dow);
    setPayAnchorDate(anchor);
    setWorkingDaysPerMonth(workDays);

    const now = new Date();
    const todayStr = formatLocalDate(now);
    setCurrentDateKey(todayStr);

    const cycleMetrics = RavFormulas.computeCycleMetricsForSchedule(
      {
        payFrequency: freq,
        payDayOfMonth: payDay,
        payDayOfWeek: dow,
        payAnchorDate: anchor,
        workingDaysPerMonth: workDays
      },
      now
    );
    const cycleStartStr = formatLocalDate(cycleMetrics.cycleStartDate);
    const cycleEndStr = formatLocalDate(cycleMetrics.cycleEndDate);

    // 2. Charger les dépenses locales et le mode de suivi
    const [localExpenses, mode] = await Promise.all([
      StorageService.getLocalExpenses(),
      StorageService.getTrackingMode()
    ]);
    setTrackingMode(mode);

    const todayExps = localExpenses.filter(e => e.date === todayStr);
    setTodayExpenses(todayExps);
    const todayTotal = todayExps.reduce((s, e) => s + e.amount, 0);
    setSpentToday(todayTotal);

    const uniqueRecentLabels = Array.from(
      new Set(
        localExpenses
          .map(e => (e.label || '').trim())
          .filter(l => l.length > 0 && l !== 'Dépense' && l !== 'Dépense libre')
      )
    ).slice(0, 6);
    setRecentLabels(uniqueRecentLabels);

    const spentByPocket: Record<string, number> = {};
    todayExps.forEach(e => {
      spentByPocket[e.pocketKey] = (spentByPocket[e.pocketKey] || 0) + e.amount;
    });
    setSpentTodayByPocket(spentByPocket);

    if (freq === 'DAILY') {
      // Mode Payé par Jour (100% Argent Réel) : cumul des gains du jour + Part loyer/factures (1×/j) + Report
      const dailyIncomesList = await StorageService.getDailyIncomes();
      const todayEntries = dailyIncomesList.filter(i => i.date === todayStr);
      setTodayIncomeEntries(todayEntries);

      const dailyIncomesByDate: Record<string, number> = {};
      dailyIncomesList.forEach(item => {
        dailyIncomesByDate[item.date] = (dailyIncomesByDate[item.date] || 0) + item.amount;
      });

      const expensesByDate: Record<string, number> = {};
      localExpenses.forEach(e => {
        expensesByDate[e.date] = (expensesByDate[e.date] || 0) + e.amount;
      });

      const dailyCalc = RavFormulas.calculateDailyModeBudget({
        monthlyFixedCharges: calib?.fixedChargesTotal || 0,
        monthlySanctuarySavings: calib?.sanctuarySavings || 0,
        workingDaysPerMonth: workDays,
        enableRollover: calib?.enableDailyRollover !== false,
        rolloverStartDate: calib?.payAnchorDate || (calib?.updatedAt ? calib.updatedAt.split('T')[0] : todayStr),
        dailyIncomesByDate,
        expensesByDate,
        referenceDate: now
      });

      setTodayIncome(dailyCalc.todayIncome);
      setRolloverAmount(dailyCalc.rolloverFromPreviousDays);
      setTodayFixedProvision(dailyCalc.fixedChargesProvisionToday);
      setTodaySavingsProvision(dailyCalc.savingsProvisionToday);
      setDailyRav(dailyCalc.totalAvailableToday);

      await runAutoClosureCheck({
        now,
        todayStr,
        todayDailyRav: dailyCalc.totalAvailableToday,
        todayTotalSpent: todayTotal,
        localExpenses,
        hasCalibration: Boolean(calib),
        calibUpdatedDate: calib?.updatedAt ? calib.updatedAt.split('T')[0] : undefined,
        currSymbol: currency
      });
      return;
    }

    // Modes multi-jours (WEEKLY, BIWEEKLY, SEMI_MONTHLY, MONTHLY)
    setRolloverAmount(0);
    const budgetCalc = RavFormulas.calculateCycleBudget({
      incomePerPay: calib?.netIncome || 0,
      monthlyFixedCharges: calib?.fixedChargesTotal || 0,
      monthlySanctuarySavings: calib?.sanctuarySavings || 0,
      payFrequency: freq,
      workingDaysPerMonth: workDays
    });
    const initialRavM = calib?.monthlyRav ?? budgetCalc.cycleBudget;

    // Dépenses antérieures dans le cycle en cours (comparaison fiable YYYY-MM-DD)
    const priorExps = localExpenses.filter(
      e => e.date >= cycleStartStr && e.date <= cycleEndStr && e.date < todayStr
    );
    const priorTotal = priorExps.reduce((s, e) => s + e.amount, 0);

    const dynamicDaily = RavFormulas.calculateDailyRav({
      initialRavM,
      totalSpentPriorInCycle: priorTotal,
      remainingDays: cycleMetrics.remainingDays,
      strategy,
      isWeekendToday: [0, 6].includes(now.getDay()),
      referenceDate: now
    });

    setDailyRav(dynamicDaily);

    await runAutoClosureCheck({
      now,
      todayStr,
      todayDailyRav: dynamicDaily,
      todayTotalSpent: todayTotal,
      localExpenses,
      hasCalibration: Boolean(calib),
      calibUpdatedDate: calib?.updatedAt ? calib.updatedAt.split('T')[0] : undefined,
      currSymbol: currency
    });
  }, [currency, runAutoClosureCheck]);

  const syncAndRefresh = useCallback(async () => {
    if (!isPro) {
      setSyncStatus('SYNCED');
      await refreshFinancialEngine();
      return;
    }

    setSyncStatus('SYNCING');
    const res = await ApiService.hydrateFromRemote();

    if (res.synced > 0) {
      setSyncCount((prev) => prev + res.synced);
    }

    if (res.error && !res.cycleLoaded && res.expensesCount === 0) {
      setSyncStatus('OFFLINE');
    } else {
      setSyncStatus('SYNCED');
    }

    const updatedPockets = await StorageService.getLocalPockets();
    if (updatedPockets && updatedPockets.length > 0) {
      setUserPockets(updatedPockets);
    }

    await refreshFinancialEngine();
  }, [isPro, refreshFinancialEngine]);

  const handlePullToRefresh = async () => {
    setRefreshing(true);
    await syncAndRefresh();
    setRefreshing(false);
  };

  useEffect(() => {
    // 0. Récupérer l'utilisateur courant pour sa devise et son nom
    const activeUser = currentUser;
    if (activeUser) {
      const name = activeUser.username ? `@${activeUser.username}` : (activeUser.email ? activeUser.email.split('@')[0] : '');
      if (name) setUserName(name);
      if (activeUser.currency) {
        const symbolMap: Record<string, string> = {
          EUR: '€',
          FCFA: 'FCFA',
          USD: '$',
          CHF: 'CHF'
        };
        setCurrency(symbolMap[activeUser.currency] || activeUser.currency);
      }
    } else {
      StorageService.getCurrentUser().then(user => {
        if (user) {
          const name = user.username ? `@${user.username}` : (user.email ? user.email.split('@')[0] : '');
          if (name) setUserName(name);
          if (user.currency) {
            const symbolMap: Record<string, string> = {
              EUR: '€',
              FCFA: 'FCFA',
              USD: '$',
              CHF: 'CHF'
            };
            setCurrency(symbolMap[user.currency] || user.currency);
          }
        }
      });
    }

    // 1. Charger les poches et le calcul local immédiatement (0ms)
    StorageService.getLocalPockets().then((local) => {
      if (local && local.length > 0) setUserPockets(local);
    });
    refreshFinancialEngine();

    // 2. Synchronisation bidirectionnelle avec PostgreSQL (cycle actif, dépenses, poches)
    syncAndRefresh();
  }, [currentUser, refreshFinancialEngine, syncAndRefresh]);

  // Recalcul automatique au retour d'arrière-plan (AppState), clôture auto à 23h59 locale et bascule à minuit
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (appStateRef.current.match(/inactive|background/) && nextState === 'active') {
        syncAndRefresh();
      }
      appStateRef.current = nextState;
    });

    const dayCheckInterval = setInterval(() => {
      const now = new Date();
      const nowKey = formatLocalDate(now);
      if (nowKey !== currentDateKey) {
        syncAndRefresh();
      } else if (now.getHours() === 23 && now.getMinutes() >= 59 && !isTodayClosed) {
        refreshFinancialEngine();
      }
    }, 30000);

    return () => {
      subscription.remove();
      clearInterval(dayCheckInterval);
    };
  }, [currentDateKey, isTodayClosed, refreshFinancialEngine, syncAndRefresh]);

  const handleOpenDailyIncomeModal = () => {
    try {
      Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
    } catch (e) { }
    setIncomeInputValue('');
    setIncomeNoteValue('');
    setIncomeModalVisible(true);
  };

  const handleSaveDailyIncome = async () => {
    const parsed = parseFloat(incomeInputValue.replace(',', '.'));
    if (isNaN(parsed) || parsed <= 0) {
      return;
    }

    try {
      Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
    } catch (e) { }

    const todayStr = formatLocalDate(new Date());
    const saved = await StorageService.addDailyIncomeLocally(todayStr, parsed, incomeNoteValue.trim());
    setIncomeInputValue('');
    setIncomeNoteValue('');
    setIncomeModalVisible(false);
    await refreshFinancialEngine();

    // Synchro en arrière-plan vers PostgreSQL
    ApiService.saveDailyIncome({
      amount: parsed,
      incomeDate: todayStr,
      note: incomeNoteValue.trim(),
      clientSyncId: saved.clientSyncId
    }).catch(() => { });
  };

  const handleDeleteDailyIncome = async (id: string) => {
    try {
      Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
    } catch (e) { }
    await StorageService.deleteDailyIncomeLocally(id);
    await refreshFinancialEngine();
    ApiService.deleteDailyIncome(id).catch(() => { });
  };

  const handlePocketCardPress = (pocket: any) => {
    try {
      Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
    } catch (e) { }
    setSelectedPocketForExpense(pocket);
    setModalVisible(true);
  };

  const handleExpenseSubmit = async (pocketKey: any, amount: number, customLabel?: string) => {
    const isFree = !pocketKey || String(pocketKey).toUpperCase() === 'FREE';
    const targetPocket = isFree
      ? null
      : userPockets.find(p => p.id === pocketKey || p.name === pocketKey || (p as any).key === pocketKey);
    const resolvedLabel = customLabel?.trim() || targetPocket?.name || (isFree ? 'Dépense libre' : 'Dépense');
    const finalPocketKey = isFree ? 'FREE' : pocketKey;

    // 1. Sauvegarde locale instantanée à 0ms
    const saved = await StorageService.saveExpenseLocally({
      pocketKey: finalPocketKey,
      amount,
      label: resolvedLabel
    });

    setTodayExpenses(prev => [saved, ...prev]);
    if (resolvedLabel && resolvedLabel !== 'Dépense' && resolvedLabel !== 'Dépense libre') {
      setRecentLabels(prev => Array.from(new Set([resolvedLabel, ...prev])).slice(0, 6));
    }
    setSpentToday((prev) => prev + amount);
    if (!isFree) {
      setSpentTodayByPocket((prev) => ({
        ...prev,
        [finalPocketKey]: (prev[finalPocketKey] || 0) + amount
      }));
    }

    // 2. Synchronisation cloud multi-appareils réservée au Pass Budgéo Pro
    if (isPro) {
      setSyncStatus('SYNCING');
      ApiService.syncPendingExpenses().then((res) => {
        if (res.synced > 0) {
          setSyncCount((prev) => prev + res.synced);
          setSyncStatus('SYNCED');
        } else if (res.error) {
          setSyncStatus('OFFLINE');
        } else {
          setSyncStatus('SYNCED');
        }
      });
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: themeColors.bgDeep }]}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handlePullToRefresh}
            tintColor={themeColors.accentCyan}
          />
        }
      >
        {/* En-tête de marque avec Logo officiel Budgéo */}
        <View style={styles.header}>
          <View style={styles.brandHeaderLeft}>
            <View style={[styles.logoFrame, { borderColor: isDark ? 'rgba(197, 161, 77, 0.45)' : 'rgba(37, 80, 159, 0.25)' }]}>
              <Image
                source={require('../../assets/icon.png')}
                style={styles.headerLogo}
                resizeMode="cover"
              />
            </View>
            <View>
              <Text style={[styles.greetingSub, { color: themeColors.textSecondary }]}>
                {userName ? `Bonjour ${userName} 👋` : 'Bonjour 👋'}
              </Text>
              <Text style={[styles.greetingTitle, { color: themeColors.textPrimary }]}>Budgéo</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            <TouchableOpacity
              style={[
                styles.devisePill,
                !isPro
                  ? { backgroundColor: 'rgba(197, 161, 77, 0.14)', borderColor: 'rgba(197, 161, 77, 0.4)' }
                  : syncStatus === 'OFFLINE'
                    ? { backgroundColor: 'rgba(239, 68, 68, 0.14)', borderColor: 'rgba(239, 68, 68, 0.35)' }
                    : { backgroundColor: 'rgba(16, 185, 129, 0.14)', borderColor: 'rgba(16, 185, 129, 0.35)' }
              ]}
              onPress={() => onOpenProModal?.()}
              activeOpacity={0.8}
            >
              <Text style={[
                styles.deviseText,
                !isPro
                  ? { color: '#C5A14D' }
                  : syncStatus === 'OFFLINE'
                    ? { color: themeColors.accentRose }
                    : { color: '#10B981' }
              ]}>
                {!isPro
                  ? '📱 Local'
                  : syncStatus === 'OFFLINE'
                    ? '⚡ Local'
                    : syncCount > 0
                      ? `☁️ Sync (${syncCount})`
                      : '☁️ Cloud'}
              </Text>
            </TouchableOpacity>
            <View style={[styles.devisePill, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}>
              <Text style={[styles.deviseText, { color: themeColors.accentAmber }]}>{currency}</Text>
            </View>
          </View>
        </View>

        {/* Badge Cycle Adaptatif (Fréquence • Mode de saisie • Stratégie) */}
        <View style={[styles.cycleBadge, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}>
          <Text style={[styles.cycleText, { color: themeColors.textSecondary, flexShrink: 1 }]} numberOfLines={1}>
            {payFrequency === 'DAILY' ? (
              <>
                ☀️ <Text style={{ color: themeColors.accentAmber, fontWeight: '700' }}>Mode Journalier</Text>
                {rolloverAmount > 0 ? (
                  <> • <Text style={{ color: '#10B981', fontWeight: '700' }}>+{Math.round(rolloverAmount)}</Text></>
                ) : null}
              </>
            ) : (
              <>
                Jour <Text style={{ color: themeColors.accentCyan }}>{metrics.elapsedDays}/{metrics.totalDays}</Text>
                {' '}• {payFrequency === 'WEEKLY' ? 'Semaine' : (payFrequency === 'BIWEEKLY' || payFrequency === 'SEMI_MONTHLY') ? 'Quinzaine' : `${metrics.remainingDays}j`}
              </>
            )}
          </Text>

          {/* Option de saisie choisie au centre (entre Mode et Rollover) */}
          <View
            style={[
              styles.trackingModeBadge,
              {
                backgroundColor: isDark ? 'rgba(56, 189, 248, 0.12)' : '#EBF1FB',
                borderColor: isDark ? 'rgba(56, 189, 248, 0.3)' : '#BFDBFE'
              }
            ]}
          >
            <Text style={[styles.trackingModeBadgeText, { color: themeColors.accentCyan }]} numberOfLines={1}>
              {trackingMode === 'FREE' ? '✍️ Saisie libre' : '📁 Poches'}
            </Text>
          </View>

          <View style={[
            styles.modePill,
            payFrequency === 'DAILY' && {
              backgroundColor: 'rgba(197, 161, 77, 0.16)',
              borderColor: 'rgba(197, 161, 77, 0.35)',
              borderWidth: 1
            },
            payFrequency !== 'DAILY' && isWeekendToday && weekendStrategy === 'DYNAMIC_WEIGHT' && {
              backgroundColor: 'rgba(139, 92, 246, 0.2)',
              borderColor: themeColors.accentViolet,
              borderWidth: 1
            }
          ]}>
            <Text style={[
              styles.modeText,
              payFrequency === 'DAILY' && { color: themeColors.accentAmber, fontWeight: '800' },
              payFrequency !== 'DAILY' && isWeekendToday && weekendStrategy === 'DYNAMIC_WEIGHT' && {
                color: isDark ? '#C4B5FD' : '#7C3AED',
                fontWeight: '800'
              }
            ]}>
              {payFrequency === 'DAILY'
                ? '🔄 Rollover Actif'
                : isWeekendToday && weekendStrategy === 'DYNAMIC_WEIGHT'
                  ? '🎉 Week-end Boost (w=2.0)'
                  : weekendStrategy === 'DYNAMIC_WEIGHT'
                    ? 'Pondéré Week-end (w=2.0)'
                    : weekendStrategy === 'WEEKEND_PACK'
                      ? 'Pack Week-end'
                      : 'Rollover'}
            </Text>
          </View>
        </View>

        {/* Notification de clôture automatique à 23h59 */}
        {autoClosureBanner ? (
          <View
            style={[
              styles.autoClosureBanner,
              {
                backgroundColor: isDark ? 'rgba(139, 92, 246, 0.16)' : '#EDE9FE',
                borderColor: themeColors.accentViolet
              }
            ]}
          >
            <Text style={[styles.autoClosureBannerText, { color: isDark ? '#EDE9FE' : '#4C1D95' }]}>
              {autoClosureBanner}
            </Text>
            <TouchableOpacity onPress={() => setAutoClosureBanner(null)} style={{ paddingLeft: 8 }}>
              <Text style={{ color: themeColors.textMuted, fontWeight: '800' }}>✕</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Carte Vitrine : Jauge Vivante du Budget du Jour + Mini-Synthèse */}
        <View
          style={[
            styles.heroGaugeCard,
            {
              backgroundColor: themeColors.bgCard,
              borderColor: isDark ? 'rgba(56, 189, 248, 0.22)' : themeColors.borderSubtle
            }
          ]}
        >
          <CircularGauge
            remainingDailyRav={Math.max(0, dailyRav - spentToday)}
            totalDailyRav={dailyRav}
            currency={currency}
          />

          <View style={[styles.gaugeFooterStats, { borderTopColor: themeColors.borderSubtle }]}>
            <View style={styles.gaugeStatItem}>
              <Text style={[styles.gaugeStatLabel, { color: themeColors.textMuted }]}>BUDGET DU JOUR</Text>
              <Text style={[styles.gaugeStatVal, { color: themeColors.textPrimary }]}>
                {currency === 'FCFA' ? Math.round(dailyRav).toLocaleString('fr-FR') : dailyRav.toFixed(2)} {currency}
              </Text>
            </View>
            <View style={[styles.gaugeStatDivider, { backgroundColor: themeColors.borderSubtle }]} />
            <View style={styles.gaugeStatItem}>
              <Text style={[styles.gaugeStatLabel, { color: themeColors.textMuted }]}>DÉPENSÉ</Text>
              <Text style={[styles.gaugeStatVal, { color: spentToday > dailyRav && dailyRav > 0 ? themeColors.accentRose : themeColors.accentCyan }]}>
                {currency === 'FCFA' ? Math.round(spentToday).toLocaleString('fr-FR') : spentToday.toFixed(2)} {currency}
              </Text>
            </View>
          </View>
        </View>

        {/* Bouton « 💰 Encaisser un gain » (Mode Payé par Jour — 100% Argent Réel, gains cumulables) */}
        {payFrequency === 'DAILY' ? (
          <TouchableOpacity
            style={[
              styles.dailyIncomeCard,
              {
                backgroundColor: isDark ? 'rgba(197, 161, 77, 0.14)' : '#FEF9E7',
                borderColor: themeColors.accentAmber
              }
            ]}
            onPress={handleOpenDailyIncomeModal}
            activeOpacity={0.85}
          >
            <View style={styles.eveningLeft}>
              <View style={[styles.moonBox, { backgroundColor: 'rgba(197, 161, 77, 0.25)' }]}>
                <Text style={{ fontSize: 16 }}>💰</Text>
              </View>
              <View style={{ flexShrink: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={[styles.eveningTitle, { color: themeColors.textPrimary }]}>
                    Encaissé : {currency === 'FCFA' ? Math.round(todayIncome).toLocaleString('fr-FR') : todayIncome.toFixed(2)} {currency}
                  </Text>
                  {todayIncomeEntries.length > 0 ? (
                    <Text style={[styles.dailyIncomeTag, { color: '#10B981' }]}>
                      {todayIncomeEntries.length} gain{todayIncomeEntries.length > 1 ? 's' : ''}
                    </Text>
                  ) : null}
                </View>
                <Text style={[styles.eveningSub, { color: themeColors.textSecondary }]} numberOfLines={1}>
                  {todayIncome > 0
                    ? `Part loyer/factures${todaySavingsProvision > 0 ? ' & épargne' : ''} : -${Math.round(todayFixedProvision + todaySavingsProvision)} ${currency}${rolloverAmount > 0 ? ` • Report +${Math.round(rolloverAmount)}` : ''}`
                    : rolloverAmount > 0
                      ? `Report réel veille : +${Math.round(rolloverAmount)} ${currency} • Ajoutez vos gains`
                      : '100% argent réel • Touchez pour ajouter un gain'}
                </Text>
              </View>
            </View>
            <View style={[styles.eveningBadge, { backgroundColor: themeColors.accentAmber }]}>
              <Text style={[styles.eveningBadgeText, { color: '#060E1E' }]}>+ Gain</Text>
            </View>
          </TouchableOpacity>
        ) : null}

        {/* Bouton de Saisie Unique (raffiné, selon le mode choisi par l'utilisateur) */}
        <TouchableOpacity
          style={[
            styles.ctaButton,
            {
              backgroundColor: themeColors.accentEmerald,
              borderColor: isDark ? 'rgba(56, 189, 248, 0.45)' : 'rgba(255, 255, 255, 0.25)'
            }
          ]}
          onPress={() => {
            setSelectedPocketForExpense(null);
            setModalVisible(true);
          }}
          activeOpacity={0.85}
        >
          <View style={styles.ctaLeft}>
            <View style={styles.ctaIconBox}>
              <Text style={{ fontSize: 15 }}>💸</Text>
            </View>
            <Text style={styles.ctaLabel} numberOfLines={1}>
              Saisir une dépense
            </Text>
          </View>
          <View style={styles.ctaBadge}>
            <Text style={styles.ctaBadgeText}>+ Ajouter</Text>
          </View>
        </TouchableOpacity>

        {trackingMode === 'POCKETS' ? (
          <>
            {/* Bouton raffiné de clôture de la journée */}
            <TouchableOpacity
              style={[
                styles.eveningCard,
                {
                  backgroundColor: isDark ? 'rgba(14, 28, 58, 0.92)' : '#F8FAFF',
                  borderColor: isTodayClosed
                    ? 'rgba(16, 185, 129, 0.45)'
                    : isDark
                      ? 'rgba(129, 140, 248, 0.35)'
                      : '#CBD5F5'
                }
              ]}
              onPress={() => setEveningVisible(true)}
              activeOpacity={0.85}
            >
              <View style={styles.eveningLeft}>
                <View
                  style={[
                    styles.moonBox,
                    {
                      backgroundColor: isTodayClosed
                        ? 'rgba(16, 185, 129, 0.16)'
                        : isDark
                          ? 'rgba(129, 140, 248, 0.16)'
                          : 'rgba(99, 102, 241, 0.12)',
                      borderColor: isTodayClosed
                        ? 'rgba(16, 185, 129, 0.3)'
                        : 'rgba(129, 140, 248, 0.25)'
                    }
                  ]}
                >
                  <Text style={{ fontSize: 14 }}>{isTodayClosed ? '✅' : '🌙'}</Text>
                </View>
                <View style={{ flexShrink: 1 }}>
                  <Text style={[styles.eveningTitle, { color: themeColors.textPrimary }]} numberOfLines={1}>
                    {isTodayClosed ? 'Journée clôturée' : 'Clôturer ma journée'}
                  </Text>
                </View>
              </View>
              <View
                style={[
                  styles.eveningBadge,
                  {
                    backgroundColor: isTodayClosed
                      ? 'rgba(16, 185, 129, 0.15)'
                      : isDark
                        ? 'rgba(129, 140, 248, 0.16)'
                        : 'rgba(99, 102, 241, 0.12)',
                    borderColor: isTodayClosed
                      ? 'rgba(16, 185, 129, 0.35)'
                      : isDark
                        ? 'rgba(129, 140, 248, 0.35)'
                        : 'rgba(99, 102, 241, 0.25)'
                  }
                ]}
              >
                <Text style={[styles.eveningBadgeText, { color: isTodayClosed ? '#10B981' : (isDark ? '#C7D2FE' : '#4F46E5') }]}>
                  {isTodayClosed ? 'Fait ✓' : 'Auto 23h59'}
                </Text>
              </View>
            </TouchableOpacity>

            {/* Grille Dynamique des Poches Budgétaires */}
            <View style={styles.pocketsSection}>
              <View style={styles.pocketsHeaderRow}>
                <Text style={[styles.sectionTitle, { color: themeColors.textPrimary }]}>📁 Vos {distributedPockets.length} Poches</Text>
                <TouchableOpacity
                  style={styles.btnManagePockets}
                  onPress={() => setPocketsModalVisible(true)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.btnManagePocketsText}>⚙️ Gérer mes poches</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.pocketsGridContainer}>
                {distributedPockets.map((p) => (
                  <View key={p.id} style={styles.pocketCardWrapper}>
                    <PocketCard
                      pocket={p}
                      currency={currency}
                      onPress={() => handlePocketCardPress(p)}
                    />
                  </View>
                ))}
              </View>
            </View>
          </>
        ) : (
          /* Mode Saisie Libre : Journal direct des dépenses du jour */
          <View style={styles.pocketsSection}>
            <View style={styles.pocketsHeaderRow}>
              <Text style={[styles.sectionTitle, { color: themeColors.textPrimary }]}>
                🧾 Dépenses du jour ({todayExpenses.length})
              </Text>
              <Text style={[styles.freeSpentBadge, { color: themeColors.accentCyan }]}>
                Total : {spentToday.toFixed(2)} {currency}
              </Text>
            </View>

            {todayExpenses.length === 0 ? (
              <View
                style={[
                  styles.freeEmptyCard,
                  {
                    backgroundColor: themeColors.bgCard,
                    borderColor: themeColors.borderSubtle
                  }
                ]}
              >
                <Text style={{ fontSize: 26, marginBottom: 6 }}>✨</Text>
                <Text style={[styles.freeEmptyTitle, { color: themeColors.textPrimary }]}>
                  Aucune dépense saisie aujourd'hui
                </Text>
                <Text style={[styles.freeEmptySub, { color: themeColors.textSecondary }]}>
                  Votre budget du jour ({dailyRav.toFixed(2)} {currency}) est encore intact. Touchez « Saisir une dépense » pour noter un achat librement.
                </Text>
              </View>
            ) : (
              todayExpenses.map(exp => (
                <View
                  key={exp.id}
                  style={[
                    styles.freeExpenseRow,
                    {
                      backgroundColor: themeColors.bgCard,
                      borderColor: themeColors.borderSubtle,
                      borderLeftColor: themeColors.accentCyan,
                      borderLeftWidth: 3.5
                    }
                  ]}
                >
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={[styles.freeExpenseLabel, { color: themeColors.textPrimary }]} numberOfLines={1}>
                      {exp.label || 'Dépense libre'}
                    </Text>
                    <Text style={[styles.freeExpenseSub, { color: themeColors.textMuted }]}>
                      Aujourd'hui
                    </Text>
                  </View>
                  <Text style={[styles.freeExpenseAmount, { color: themeColors.textPrimary }]}>
                    -{exp.amount.toFixed(2)} {currency}
                  </Text>
                </View>
              ))
            )}
          </View>
        )}

        {/* Accès Rapide Tableau de Bord de Supervision */}
        {onOpenSupervision ? (
          <TouchableOpacity
            style={[
              styles.supervisionBanner,
              {
                backgroundColor: isDark ? 'rgba(37, 80, 159, 0.22)' : '#EBF1FB',
                borderColor: isDark ? 'rgba(56, 189, 248, 0.35)' : '#BFDBFE'
              }
            ]}
            onPress={onOpenSupervision}
            activeOpacity={0.85}
          >
            <View style={styles.eveningLeft}>
              <View style={[styles.moonBox, { backgroundColor: isDark ? 'rgba(56, 189, 248, 0.2)' : 'rgba(30, 77, 161, 0.12)' }]}>
                <Text style={{ fontSize: 16 }}>📈</Text>
              </View>
              <View>
                <Text style={[styles.eveningTitle, { color: themeColors.textPrimary }]}>
                  Tableau de bord de supervision {!isPro ? '👑' : ''}
                </Text>
                <Text style={[styles.eveningSub, { color: themeColors.textSecondary }]}>
                  {isPro
                    ? 'Courbes 7j, quotas, exports PDF & Word'
                    : 'Fonction Pass Budgéo Pro • Courbes & Exports'}
                </Text>
              </View>
            </View>
            <Text style={[styles.supervisionArrow, { color: themeColors.accentCyan }]}>→</Text>
          </TouchableOpacity>
        ) : null}

        {/* Carte Nudge IA */}
        <AiNudgeCard nudge={nudge} currency={currency} />
      </ScrollView>

      {/* Modal Saisie 2-Taps ou Saisie Libre */}
      <NumpadModal
        visible={modalVisible}
        onClose={() => {
          setModalVisible(false);
          setSelectedPocketForExpense(null);
        }}
        onValidate={handleExpenseSubmit}
        pockets={distributedPockets}
        currency={currency}
        initialPocket={selectedPocketForExpense}
        trackingMode={trackingMode}
        recentLabels={recentLabels}
      />

      {/* Modal de Gestion & Personnalisation des Poches */}
      <PocketsManagementModal
        visible={pocketsModalVisible}
        onClose={() => setPocketsModalVisible(false)}
        pockets={userPockets}
        onPocketsUpdated={(updated) => setUserPockets(updated)}
      />

      {/* Modal Clôture du Soir (Bilan 20h30) */}
      <EveningRitualModal
        visible={eveningVisible}
        onClose={() => setEveningVisible(false)}
        allocatedDailyRav={dailyRav}
        spentTodayByPocket={spentTodayByPocket}
        currency={currency}
        onComplete={async (adj) => {
          setSpentTodayByPocket(adj);
          const total = Object.values(adj).reduce((s, v) => s + v, 0);
          setSpentToday(total);
          const todayStr = formatLocalDate(new Date());
          await StorageService.saveDailyClosure({
            date: todayStr,
            allocatedDailyRav: dailyRav,
            totalSpent: total,
            surplusOrDeficit: Number((dailyRav - total).toFixed(2)),
            mode: 'MANUAL',
            closedAt: new Date().toISOString()
          });
          setIsTodayClosed(true);
          ApiService.syncPendingExpenses().catch(() => { });
        }}
      />

      {/* Modal Rapide « 💰 Encaisser un gain » (Mode Payé par Jour — gains multiples cumulables) */}
      <Modal
        visible={incomeModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setIncomeModalVisible(false)}
      >
        <View style={[styles.incomeModalOverlay, { paddingBottom: bottomOffset }]}>
          <View
            style={[
              styles.incomeModalCard,
              {
                backgroundColor: themeColors.bgSurface,
                borderColor: themeColors.borderSubtle,
                maxHeight: maxModalHeight
              }
            ]}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: cardBottomPadding }}
            >
              <View style={styles.incomeModalHeader}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={[styles.incomeModalTitle, { color: themeColors.textPrimary }]}>
                    💰 Encaisser un gain
                  </Text>
                  <Text style={[styles.incomeModalSub, { color: themeColors.textSecondary }]}>
                    Ajoutez chaque salaire ou tâche payée aujourd'hui (cumul automatique)
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.incomeModalClose}
                  onPress={() => setIncomeModalVisible(false)}
                >
                  <Text style={{ color: themeColors.textSecondary, fontWeight: '800' }}>✕</Text>
                </TouchableOpacity>
              </View>

              <Text style={[styles.incomeFieldLabel, { color: themeColors.textSecondary }]}>
                MONTANT ENCAISSÉ ({currency})
              </Text>
              <TextInput
                style={[
                  styles.incomeInputLarge,
                  {
                    backgroundColor: themeColors.bgInput,
                    borderColor: themeColors.borderSubtle,
                    color: themeColors.accentAmber
                  }
                ]}
                keyboardType="numeric"
                value={incomeInputValue}
                onChangeText={setIncomeInputValue}
                placeholder="Ex: 3000"
                placeholderTextColor={themeColors.textMuted}
              />

              {/* Boutons Préréglages Rapides */}
              <View style={styles.incomePresetsRow}>
                {(currency === 'FCFA' ? ['1000', '2000', '5000', '10000'] : ['10', '25', '50', '100']).map(val => (
                  <TouchableOpacity
                    key={val}
                    style={[styles.incomePresetBtn, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}
                    onPress={() => setIncomeInputValue(val)}
                  >
                    <Text style={[styles.incomePresetText, { color: themeColors.accentCyan }]}>
                      +{val}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[styles.incomeFieldLabel, { color: themeColors.textSecondary, marginTop: 10 }]}>
                TÂCHE / SOURCE (OPTIONNEL)
              </Text>
              <TextInput
                style={[
                  styles.incomeNoteInput,
                  {
                    backgroundColor: themeColors.bgInput,
                    borderColor: themeColors.borderSubtle,
                    color: themeColors.textPrimary
                  }
                ]}
                value={incomeNoteValue}
                onChangeText={setIncomeNoteValue}
                placeholder="Ex: Livraison, Prestation, Ventes matin..."
                placeholderTextColor={themeColors.textMuted}
              />

              <TouchableOpacity
                style={[
                  styles.incomeSaveBtn,
                  { backgroundColor: themeColors.accentEmerald },
                  (!incomeInputValue || parseFloat(incomeInputValue.replace(',', '.')) <= 0) && { opacity: 0.45 }
                ]}
                onPress={handleSaveDailyIncome}
                disabled={!incomeInputValue || parseFloat(incomeInputValue.replace(',', '.')) <= 0}
                activeOpacity={0.85}
              >
                <Text style={styles.incomeSaveBtnText}>✅ Ajouter cet encaissement</Text>
              </TouchableOpacity>

              {/* Liste des gains déjà encaissés aujourd'hui */}
              {todayIncomeEntries.length > 0 ? (
                <View style={[styles.todayIncomesList, { borderTopColor: themeColors.borderSubtle }]}>
                  <Text style={[styles.incomeFieldLabel, { color: themeColors.textMuted, marginBottom: 8 }]}>
                    ENCAISSEMENTS D'AUJOURD'HUI ({todayIncomeEntries.length}) • TOTAL : {currency === 'FCFA' ? Math.round(todayIncome).toLocaleString('fr-FR') : todayIncome.toFixed(2)} {currency}
                  </Text>
                  {todayIncomeEntries.map(entry => (
                    <View
                      key={entry.id}
                      style={[
                        styles.todayIncomeRow,
                        { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }
                      ]}
                    >
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <Text style={[styles.todayIncomeAmount, { color: '#10B981' }]}>
                          +{currency === 'FCFA' ? Math.round(entry.amount).toLocaleString('fr-FR') : entry.amount.toFixed(2)} {currency}
                        </Text>
                        <Text style={[styles.todayIncomeNote, { color: themeColors.textSecondary }]} numberOfLines={1}>
                          {entry.note || 'Encaissement du jour'}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.deleteIncomeBtn}
                        onPress={() => handleDeleteDailyIncome(entry.id)}
                      >
                        <Text style={{ fontSize: 13 }}>🗑️</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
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
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14
  },
  brandHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
    marginRight: 8
  },
  logoFrame: {
    width: 42,
    height: 42,
    borderRadius: 13,
    overflow: 'hidden',
    borderWidth: 1.5,
    shadowColor: '#25509F',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.38,
    shadowRadius: 8,
    elevation: 6
  },
  headerLogo: {
    width: '100%',
    height: '100%'
  },
  greetingSub: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6
  },
  greetingTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: colors.textPrimary,
    letterSpacing: -0.4,
    lineHeight: 25
  },
  heroGaugeCard: {
    borderRadius: 24,
    borderWidth: 1,
    paddingTop: 6,
    paddingBottom: 14,
    paddingHorizontal: 14,
    marginBottom: 12,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 18,
    elevation: 6
  },
  gaugeFooterStats: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: 12,
    marginTop: 4,
    borderTopWidth: 1
  },
  gaugeStatItem: {
    flex: 1,
    alignItems: 'center'
  },
  gaugeStatDivider: {
    width: 1,
    height: 26
  },
  gaugeStatLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginBottom: 2
  },
  gaugeStatVal: {
    fontSize: 13.5,
    fontWeight: '800'
  },
  devisePill: {
    backgroundColor: colors.bgCard,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  deviseText: {
    color: colors.textPrimary,
    fontWeight: '700',
    fontSize: 12
  },
  cycleBadge: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 10
  },
  cycleText: {
    color: colors.textSecondary,
    fontSize: 11
  },
  modePill: {
    backgroundColor: 'rgba(139, 92, 246, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99
  },
  modeText: {
    color: colors.accentViolet,
    fontSize: 10,
    fontWeight: '700'
  },
  ctaButton: {
    backgroundColor: colors.accentEmerald,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    marginBottom: 9,
    shadowColor: '#25509F',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 4
  },
  ctaLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    marginRight: 8
  },
  ctaIconBox: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  ctaLabel: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.15,
    color: '#FFFFFF'
  },
  ctaBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99
  },
  ctaBadgeText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700'
  },
  pocketsSection: {
    marginVertical: 10
  },
  pocketsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10
  },
  btnManagePockets: {
    backgroundColor: 'rgba(139, 92, 246, 0.15)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.3)'
  },
  btnManagePocketsText: {
    fontSize: 11.5,
    color: colors.accentViolet,
    fontWeight: '700'
  },
  pocketsGridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between'
  },
  pocketCardWrapper: {
    width: '48.5%',
    marginBottom: 10
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary
  },
  eveningCard: {
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10
  },
  eveningLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    marginRight: 8
  },
  moonBox: {
    width: 30,
    height: 30,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  eveningTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: 0.1,
    color: '#FFFFFF'
  },
  eveningSub: {
    fontSize: 11,
    color: '#A5B4FC'
  },
  eveningBadge: {
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99
  },
  eveningBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.2
  },
  supervisionBanner: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  supervisionArrow: {
    fontSize: 18,
    fontWeight: '800',
    paddingRight: 4
  },
  dailyIncomeCard: {
    borderWidth: 1.5,
    borderRadius: 18,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8
  },
  dailyIncomeTag: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase'
  },
  incomeModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(6, 14, 30, 0.85)',
    justifyContent: 'flex-end'
  },
  incomeModalCard: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingTop: 20,
    paddingHorizontal: 20,
    paddingBottom: 0,
    borderWidth: 1
  },
  incomeModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16
  },
  incomeModalTitle: {
    fontSize: 18,
    fontWeight: '800'
  },
  incomeModalSub: {
    fontSize: 12,
    marginTop: 2
  },
  incomeModalClose: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  incomeFieldLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 6
  },
  incomeInputLarge: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 24,
    fontWeight: '900'
  },
  incomePresetsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10
  },
  incomePresetBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center'
  },
  incomePresetText: {
    fontSize: 11,
    fontWeight: '700'
  },
  incomeNoteInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    marginBottom: 14
  },
  incomeSaveBtn: {
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center'
  },
  incomeSaveBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800'
  },
  todayIncomesList: {
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1
  },
  todayIncomeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 6
  },
  todayIncomeAmount: {
    fontSize: 14,
    fontWeight: '800'
  },
  todayIncomeNote: {
    fontSize: 11,
    marginTop: 1
  },
  deleteIncomeBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(244, 63, 94, 0.12)'
  },
  autoClosureBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10
  },
  autoClosureBannerText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    lineHeight: 16
  },
  trackingModeBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 99,
    borderWidth: 1
  },
  trackingModeBadgeText: {
    fontSize: 10,
    fontWeight: '800'
  },
  freeSpentBadge: {
    fontSize: 12,
    fontWeight: '800'
  },
  freeEmptyCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    alignItems: 'center'
  },
  freeEmptyTitle: {
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 4
  },
  freeEmptySub: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17
  },
  freeExpenseRow: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8
  },
  freeExpenseLabel: {
    fontSize: 13.5,
    fontWeight: '700'
  },
  freeExpenseSub: {
    fontSize: 10.5,
    marginTop: 1
  },
  freeExpenseAmount: {
    fontSize: 14,
    fontWeight: '800'
  }
});
