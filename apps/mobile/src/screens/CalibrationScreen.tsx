import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  SafeAreaView,
  ActivityIndicator,
  Switch
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { RavFormulas, PayFrequency } from '@rav/engine';
import { StorageService, UserProfileCalibration } from '../services/storage';
import { ApiService } from '../services/api';
import { useTheme } from '../theme/ThemeContext';
import { colors } from '../theme/colors';
import { SupportContactBar } from '../components/SupportContactBar';

const WEEKDAYS_FR = [
  { key: 1, label: 'Lun' },
  { key: 2, label: 'Mar' },
  { key: 3, label: 'Mer' },
  { key: 4, label: 'Jeu' },
  { key: 5, label: 'Ven' },
  { key: 6, label: 'Sam' },
  { key: 0, label: 'Dim' }
];

function todayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const CalibrationScreen: React.FC<{ currentUser?: any; onCalibrationSaved?: () => void }> = ({
  currentUser,
  onCalibrationSaved
}) => {
  const { colors: themeColors, isDark } = useTheme();
  const getSymbol = (c?: string) => {
    const symbolMap: Record<string, string> = {
      EUR: '€',
      FCFA: 'FCFA',
      USD: '$',
      CHF: 'CHF'
    };
    return c ? (symbolMap[c] || c) : '€';
  };

  const [currency, setCurrency] = useState(getSymbol(currentUser?.currency));
  const [payFrequency, setPayFrequency] = useState<PayFrequency>('MONTHLY');
  const [income, setIncome] = useState('2400');
  const [fixedCharges, setFixedCharges] = useState('1250');
  const [savings, setSavings] = useState('200');
  const [payDay, setPayDay] = useState('28');
  const [payDayOfWeek, setPayDayOfWeek] = useState<number>(5); // Vendredi par défaut
  const [payAnchorDate, setPayAnchorDate] = useState<string>(todayYmd());
  const [workingDaysPerMonth, setWorkingDaysPerMonth] = useState<number>(26);
  const [enableDailyRollover, setEnableDailyRollover] = useState<boolean>(true);
  const [strategy, setStrategy] = useState<'DYNAMIC_WEIGHT' | 'WEEKEND_PACK' | 'ROLLOVER'>('DYNAMIC_WEIGHT');
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    // 1. Devise
    if (currentUser && currentUser.currency) {
      setCurrency(getSymbol(currentUser.currency));
    } else {
      StorageService.getCurrentUser().then(user => {
        if (user && user.currency) {
          setCurrency(getSymbol(user.currency));
        }
      });
    }

    // 2. Charger les valeurs précédemment enregistrées si existantes
    StorageService.getProfileCalibration().then(calib => {
      if (calib) {
        if (calib.payFrequency) setPayFrequency(calib.payFrequency);
        if (calib.netIncome !== undefined) setIncome(String(calib.netIncome));
        if (calib.fixedChargesTotal !== undefined) setFixedCharges(String(calib.fixedChargesTotal));
        if (calib.sanctuarySavings !== undefined) setSavings(String(calib.sanctuarySavings));
        if (calib.payDayOfMonth !== undefined) setPayDay(String(calib.payDayOfMonth));
        if (calib.payDayOfWeek !== undefined) setPayDayOfWeek(calib.payDayOfWeek);
        if (calib.payAnchorDate) setPayAnchorDate(calib.payAnchorDate);
        if (calib.workingDaysPerMonth !== undefined) setWorkingDaysPerMonth(calib.workingDaysPerMonth);
        if (calib.enableDailyRollover !== undefined) setEnableDailyRollover(calib.enableDailyRollover);
        if (calib.weekendStrategy) setStrategy(calib.weekendStrategy);
      }
    });
  }, [currentUser]);

  const numIncome = parseFloat(income) || 0;
  const numFixed = parseFloat(fixedCharges) || 0;
  const numSavings = parseFloat(savings) || 0;
  const numPayDay = Math.max(1, Math.min(31, parseInt(payDay, 10) || 28));

  const budgetCalc = RavFormulas.calculateCycleBudget({
    incomePerPay: numIncome,
    monthlyFixedCharges: numFixed,
    monthlySanctuarySavings: numSavings,
    payFrequency,
    workingDaysPerMonth
  });

  const cycleBudget = budgetCalc.cycleBudget;
  const now = new Date();
  const metrics = RavFormulas.computeCycleMetricsForSchedule(
    {
      payFrequency,
      payDayOfMonth: numPayDay,
      payDayOfWeek,
      payAnchorDate,
      workingDaysPerMonth
    },
    now
  );
  const isWeekend = [0, 6].includes(now.getDay());

  const dailyRavToday =
    payFrequency === 'DAILY'
      ? cycleBudget
      : RavFormulas.calculateDailyRav({
        initialRavM: cycleBudget,
        totalSpentPriorInCycle: 0,
        remainingDays: metrics.remainingDays,
        strategy,
        isWeekendToday: isWeekend,
        referenceDate: now
      });

  const dailyRavWeekday =
    payFrequency === 'DAILY'
      ? cycleBudget
      : RavFormulas.calculateDailyRav({
        initialRavM: cycleBudget,
        totalSpentPriorInCycle: 0,
        remainingDays: metrics.remainingDays,
        strategy,
        isWeekendToday: false,
        referenceDate: now
      });

  const isFortnight = payFrequency === 'SEMI_MONTHLY' || payFrequency === 'BIWEEKLY';

  const incomeLabelMap: Record<PayFrequency, string> = {
    DAILY: `Recette moyenne estimée par jour (${currency})`,
    WEEKLY: `Revenu net par semaine (${currency})`,
    SEMI_MONTHLY: `Revenu net par quinzaine (${currency})`,
    BIWEEKLY: `Revenu net par quinzaine — 14j (${currency})`,
    MONTHLY: `Revenu net mensuel (${currency})`
  };

  const cycleBudgetTitleMap: Record<PayFrequency, string> = {
    DAILY: 'Budget Net / Jour',
    WEEKLY: 'Budget de la Semaine',
    SEMI_MONTHLY: 'Budget de la Quinzaine',
    BIWEEKLY: 'Budget Quinzaine (14j)',
    MONTHLY: 'Budget Mensuel'
  };

  const formatMoney = (val: number) =>
    currency === 'FCFA' ? Math.round(val).toLocaleString('fr-FR') : val.toFixed(2);

  const provisionUnitMap: Record<PayFrequency, string> = {
    DAILY: 'jour',
    WEEKLY: 'semaine',
    SEMI_MONTHLY: 'quinzaine',
    BIWEEKLY: 'quinzaine',
    MONTHLY: 'mois'
  };

  const handleSelectMainFreq = (next: 'DAILY' | 'WEEKLY' | 'FORTNIGHT' | 'MONTHLY') => {
    try {
      Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
    } catch (e) { }
    if (next === 'FORTNIGHT') {
      setPayFrequency(prev => (prev === 'BIWEEKLY' ? 'BIWEEKLY' : 'SEMI_MONTHLY'));
    } else {
      setPayFrequency(next);
    }
  };

  const handleSave = async () => {
    try {
      Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
    } catch (e) { }

    setIsSaving(true);
    setSaveSuccessMsg(null);

    const resolvedAnchor = payFrequency === 'BIWEEKLY' ? (payAnchorDate || todayYmd()) : todayYmd();
    const resolvedIncome = payFrequency === 'DAILY' ? 0 : numIncome;
    const computedDailyRav = payFrequency === 'DAILY' ? 0 : Number(dailyRavToday);

    const calibrationData: UserProfileCalibration = {
      netIncome: resolvedIncome,
      fixedChargesTotal: numFixed,
      sanctuarySavings: numSavings,
      payFrequency,
      payDayOfMonth: numPayDay,
      payDayOfWeek,
      payAnchorDate: resolvedAnchor,
      workingDaysPerMonth,
      enableDailyRollover,
      fixedChargesProvision: budgetCalc.fixedChargesProvision,
      savingsProvision: budgetCalc.savingsProvision,
      weekendStrategy: strategy,
      dailyRav: computedDailyRav,
      monthlyRav: payFrequency === 'DAILY' ? 0 : cycleBudget,
      updatedAt: new Date().toISOString()
    };

    try {
      // 1. Sauvegarde locale instantanée à 0ms
      await StorageService.saveProfileCalibration(calibrationData);

      // 2. Synchronisation avec le backend Fastify / PostgreSQL
      await ApiService.calibrateCycle({
        declaredNetIncome: resolvedIncome,
        totalFixedCharges: numFixed,
        sanctuarySavings: numSavings,
        payFrequency,
        payDayOfMonth: numPayDay,
        payDayOfWeek,
        payAnchorDate: resolvedAnchor,
        workingDaysPerMonth,
        enableDailyRollover,
        weekendStrategy: strategy
      });

      try {
        Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
      } catch (e) { }

      setSaveSuccessMsg(
        payFrequency === 'DAILY'
          ? `Mode Journalier (100% Argent Réel) activé ! Part loyer/factures : ${formatMoney(budgetCalc.fixedChargesProvision)} ${currency}/jour travaillé (prélevée 1×/jour dès votre 1er gain).`
          : `Flux enregistrés ! ${cycleBudgetTitleMap[payFrequency]} : ${formatMoney(cycleBudget)} ${currency} (soit ${formatMoney(computedDailyRav)} ${currency}/jour sur ${metrics.totalDays} jours).`
      );

      if (onCalibrationSaved) {
        onCalibrationSaved();
      }
    } catch (err: any) {
      console.warn('Erreur sauvegarde calibration:', err);
      setSaveSuccessMsg(
        `Flux enregistrés en local ! Budget calibré à ${computedDailyRav.toFixed(2)} ${currency} / jour.`
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: themeColors.bgDeep }]}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={[styles.screenTitle, { color: themeColors.textPrimary }]}>Calibration des Flux</Text>
        <Text style={[styles.screenSubtitle, { color: themeColors.textSecondary }]}>
          Adaptez Budgéo à votre rythme réel de paie sans liaison bancaire.
        </Text>

        {/* 1. Sélecteur de Rythme de Paie (4 Fréquences) */}
        <View style={[styles.card, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}>
          <Text style={[styles.fieldLabel, { color: themeColors.textSecondary }]}>⏱️ Rythme de vos revenus</Text>
          <View style={styles.freqGrid}>
            {[
              { id: 'DAILY' as const, icon: '☀️', label: 'Jour', active: payFrequency === 'DAILY' },
              { id: 'WEEKLY' as const, icon: '🗓️', label: 'Semaine', active: payFrequency === 'WEEKLY' },
              { id: 'FORTNIGHT' as const, icon: '📆', label: 'Quinzaine', active: isFortnight },
              { id: 'MONTHLY' as const, icon: '📅', label: 'Mois', active: payFrequency === 'MONTHLY' }
            ].map(opt => (
              <TouchableOpacity
                key={opt.id}
                style={[
                  styles.freqPill,
                  {
                    backgroundColor: opt.active
                      ? themeColors.accentEmerald
                      : isDark
                        ? 'rgba(255, 255, 255, 0.04)'
                        : '#F1F5F9',
                    borderColor: opt.active ? themeColors.accentEmerald : themeColors.borderSubtle
                  }
                ]}
                onPress={() => handleSelectMainFreq(opt.id)}
                activeOpacity={0.8}
              >
                <Text style={styles.freqIcon}>{opt.icon}</Text>
                <Text
                  style={[
                    styles.freqLabel,
                    { color: opt.active ? '#FFFFFF' : themeColors.textSecondary }
                  ]}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Sous-choix spécifique pour Quinzaine */}
          {isFortnight ? (
            <View style={styles.subOptionRow}>
              <TouchableOpacity
                style={[
                  styles.subOptionBtn,
                  {
                    backgroundColor:
                      payFrequency === 'SEMI_MONTHLY'
                        ? 'rgba(56, 189, 248, 0.16)'
                        : isDark
                          ? 'rgba(255,255,255,0.03)'
                          : '#F8FAFC',
                    borderColor:
                      payFrequency === 'SEMI_MONTHLY'
                        ? themeColors.accentCyan
                        : themeColors.borderSubtle
                  }
                ]}
                onPress={() => setPayFrequency('SEMI_MONTHLY')}
              >
                <Text
                  style={[
                    styles.subOptionText,
                    {
                      color:
                        payFrequency === 'SEMI_MONTHLY'
                          ? themeColors.accentCyan
                          : themeColors.textSecondary
                    }
                  ]}
                >
                  1er & 15 du mois
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.subOptionBtn,
                  {
                    backgroundColor:
                      payFrequency === 'BIWEEKLY'
                        ? 'rgba(56, 189, 248, 0.16)'
                        : isDark
                          ? 'rgba(255,255,255,0.03)'
                          : '#F8FAFC',
                    borderColor:
                      payFrequency === 'BIWEEKLY'
                        ? themeColors.accentCyan
                        : themeColors.borderSubtle
                  }
                ]}
                onPress={() => setPayFrequency('BIWEEKLY')}
              >
                <Text
                  style={[
                    styles.subOptionText,
                    {
                      color:
                        payFrequency === 'BIWEEKLY'
                          ? themeColors.accentCyan
                          : themeColors.textSecondary
                    }
                  ]}
                >
                  Tous les 14 jours
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {/* 2. Revenu par paie (ou Explication 100% Argent Réel en mode Jour) */}
        {payFrequency === 'DAILY' ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: isDark ? 'rgba(197, 161, 77, 0.12)' : '#FEF9E7',
                borderColor: themeColors.accentAmber
              }
            ]}
          >
            <Text style={[styles.fieldLabel, { color: themeColors.accentAmber, marginBottom: 4 }]}>
              ☀️ Mode Journalier — 100% Argent Réel
            </Text>
            <Text style={[styles.helperNote, { color: themeColors.textSecondary, marginTop: 0 }]}>
              Aucun revenu estimé à l'avance : chaque matin démarre avec votre report réel de la veille, puis vous ajoutez chaque gain encaissé dans la journée depuis l'accueil (« + Gain »). La part loyer/factures est prélevée 1 seule fois par jour travaillé.
            </Text>
          </View>
        ) : (
          <View style={[styles.card, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}>
            <Text style={[styles.fieldLabel, { color: themeColors.textSecondary }]}>
              {incomeLabelMap[payFrequency]}
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: themeColors.bgInput, borderColor: themeColors.borderSubtle, color: themeColors.textPrimary }]}
              keyboardType="numeric"
              value={income}
              onChangeText={setIncome}
            />
          </View>
        )}

        {/* 3. Charges Fixes Mensuelles (avec provisionnement automatique) */}
        <View style={[styles.card, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}>
          <Text style={[styles.fieldLabel, { color: themeColors.textSecondary }]}>
            Charges Fixes Mensuelles Incompressibles ({currency} / mois)
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: themeColors.bgInput, borderColor: themeColors.borderSubtle, color: themeColors.textPrimary }]}
            keyboardType="numeric"
            value={fixedCharges}
            onChangeText={setFixedCharges}
          />
          {payFrequency !== 'MONTHLY' && numFixed > 0 ? (
            <View style={[styles.provisionBadge, { backgroundColor: 'rgba(197, 161, 77, 0.14)', borderColor: 'rgba(197, 161, 77, 0.35)' }]}>
              <Text style={[styles.provisionBadgeText, { color: themeColors.accentAmber }]}>
                🛡️ Part loyer/factures et autres charges mise de côté : {formatMoney(budgetCalc.fixedChargesProvision)} {currency} / {provisionUnitMap[payFrequency]}
              </Text>
            </View>
          ) : null}
        </View>

        {/* 4. Épargne Sanctuarisée Mensuelle */}
        <View style={[styles.card, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}>
          <Text style={[styles.fieldLabel, { color: themeColors.textSecondary }]}>
            Épargne Sanctuarisée Mensuelle (« Pay Yourself First ») ({currency} / mois)
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: themeColors.bgInput, borderColor: themeColors.borderSubtle, color: themeColors.textPrimary }]}
            keyboardType="numeric"
            value={savings}
            onChangeText={setSavings}
          />
          {payFrequency !== 'MONTHLY' && numSavings > 0 ? (
            <View style={[styles.provisionBadge, { backgroundColor: 'rgba(56, 189, 248, 0.12)', borderColor: 'rgba(56, 189, 248, 0.3)' }]}>
              <Text style={[styles.provisionBadgeText, { color: themeColors.accentCyan }]}>
                ✨ Part épargne mise de côté : {formatMoney(budgetCalc.savingsProvision)} {currency} / {provisionUnitMap[payFrequency]}
              </Text>
            </View>
          ) : null}
        </View>

        {/* 5. Paramètre d'ancrage contextuel selon la fréquence */}
        {payFrequency === 'MONTHLY' ? (
          <View style={[styles.card, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}>
            <Text style={[styles.fieldLabel, { color: themeColors.textSecondary }]}>
              Jour de versement de la paie (1-31)
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: themeColors.bgInput, borderColor: themeColors.borderSubtle, color: themeColors.textPrimary }]}
              keyboardType="numeric"
              value={payDay}
              onChangeText={setPayDay}
            />
          </View>
        ) : null}

        {payFrequency === 'WEEKLY' ? (
          <View style={[styles.card, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}>
            <Text style={[styles.fieldLabel, { color: themeColors.textSecondary }]}>
              Jour de réception de votre paie hebdomadaire
            </Text>
            <View style={styles.weekdayRow}>
              {WEEKDAYS_FR.map(day => {
                const active = payDayOfWeek === day.key;
                return (
                  <TouchableOpacity
                    key={day.key}
                    style={[
                      styles.weekdayChip,
                      {
                        backgroundColor: active
                          ? themeColors.accentEmerald
                          : isDark
                            ? 'rgba(255,255,255,0.04)'
                            : '#F1F5F9',
                        borderColor: active ? themeColors.accentEmerald : themeColors.borderSubtle
                      }
                    ]}
                    onPress={() => setPayDayOfWeek(day.key)}
                  >
                    <Text style={[styles.weekdayText, { color: active ? '#FFFFFF' : themeColors.textSecondary }]}>
                      {day.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : null}

        {payFrequency === 'BIWEEKLY' ? (
          <View style={[styles.card, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}>
            <Text style={[styles.fieldLabel, { color: themeColors.textSecondary }]}>
              Date de référence d'une paie (AAAA-MM-JJ)
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: themeColors.bgInput, borderColor: themeColors.borderSubtle, color: themeColors.textPrimary }]}
              value={payAnchorDate}
              onChangeText={setPayAnchorDate}
              placeholder="2026-12-01"
              placeholderTextColor={themeColors.textMuted}
            />
            <Text style={[styles.helperNote, { color: themeColors.textMuted }]}>
              Cycles glissants automatiques de 14 jours exacts à partir de cette date.
            </Text>
          </View>
        ) : null}

        {payFrequency === 'SEMI_MONTHLY' ? (
          <View style={[styles.card, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}>
            <Text style={[styles.fieldLabel, { color: themeColors.textSecondary }]}>
              📆 Calendrier de quinzaine fixe
            </Text>
            <Text style={[styles.helperNote, { color: themeColors.textSecondary, marginTop: 0 }]}>
              Budgéo bascule automatiquement entre la 1re quinzaine (1er au 15) et la 2e quinzaine (16 à la fin du mois).
            </Text>
          </View>
        ) : null}

        {payFrequency === 'DAILY' ? (
          <View style={[styles.card, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}>
            <Text style={[styles.fieldLabel, { color: themeColors.textSecondary }]}>
              Jours travaillés par mois (pour proratiser vos factures mensuelles)
            </Text>
            <View style={styles.workingDaysRow}>
              {[22, 26, 30].map(days => {
                const active = workingDaysPerMonth === days;
                return (
                  <TouchableOpacity
                    key={days}
                    style={[
                      styles.workingDayChip,
                      {
                        backgroundColor: active
                          ? themeColors.accentEmerald
                          : isDark
                            ? 'rgba(255,255,255,0.04)'
                            : '#F1F5F9',
                        borderColor: active ? themeColors.accentEmerald : themeColors.borderSubtle
                      }
                    ]}
                    onPress={() => setWorkingDaysPerMonth(days)}
                  >
                    <Text style={[styles.workingDayText, { color: active ? '#FFFFFF' : themeColors.textSecondary }]}>
                      {days} jours/mois
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={[styles.rolloverRow, { borderTopColor: themeColors.borderSubtle }]}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={[styles.rolloverTitle, { color: themeColors.textPrimary }]}>
                  🔄 Report automatique du surplus (Rollover)
                </Text>
                <Text style={[styles.rolloverSub, { color: themeColors.textSecondary }]}>
                  Le disponible non dépensé aujourd'hui s'ajoute automatiquement à demain pour couvrir vos jours calmes ou chômés.
                </Text>
              </View>
              <Switch
                value={enableDailyRollover}
                onValueChange={setEnableDailyRollover}
                trackColor={{
                  false: isDark ? 'rgba(255,255,255,0.15)' : '#CBD5E1',
                  true: themeColors.accentEmerald
                }}
                thumbColor="#FFFFFF"
              />
            </View>
          </View>
        ) : null}

        {/* 6. Stratégie Week-end (pour les cycles multi-jours) */}
        {payFrequency !== 'DAILY' ? (
          <View style={[styles.card, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}>
            <Text style={[styles.fieldLabel, { color: themeColors.textSecondary }]}>Stratégie Week-end & Loisirs</Text>
            {[
              { key: 'DYNAMIC_WEIGHT', label: 'Pondération Dynamique (w=2.0)' },
              { key: 'WEEKEND_PACK', label: 'Pack Week-end (Coffre Dédié 40%)' },
              { key: 'ROLLOVER', label: 'Rollover Économies' }
            ].map((item) => (
              <TouchableOpacity
                key={item.key}
                style={[
                  styles.strategyBtn,
                  { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC', borderColor: themeColors.borderSubtle },
                  strategy === item.key && styles.strategyBtnActive
                ]}
                onPress={() => setStrategy(item.key as any)}
              >
                <Text style={[
                  styles.strategyText,
                  { color: themeColors.textSecondary },
                  strategy === item.key && styles.strategyTextActive
                ]}>
                  {strategy === item.key ? '● ' : '○ '}{item.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}

        {/* Message de Succès de Sauvegarde */}
        {saveSuccessMsg ? (
          <View style={styles.successBanner}>
            <View style={styles.successBannerHeader}>
              <Text style={styles.successBannerIcon}>✅</Text>
              <Text style={styles.successBannerTitle}>Configuration Enregistrée !</Text>
              <TouchableOpacity onPress={() => setSaveSuccessMsg(null)}>
                <Text style={styles.successBannerClose}>✕</Text>
              </TouchableOpacity>
            </View>
            <Text style={[styles.successBannerText, { color: themeColors.textPrimary }]}>{saveSuccessMsg}</Text>
          </View>
        ) : null}

        {/* Preview Direct */}
        {payFrequency === 'DAILY' ? (
          <View style={[styles.previewBox, { backgroundColor: isDark ? 'rgba(37, 80, 159, 0.18)' : 'rgba(30, 77, 161, 0.08)', borderColor: themeColors.borderSubtle }]}>
            <View>
              <Text style={[styles.previewLabel, { color: themeColors.textMuted }]}>
                Part Loyer / Factures & Charges
              </Text>
              <Text style={[styles.previewVal, { color: themeColors.accentAmber }]}>
                {formatMoney(budgetCalc.fixedChargesProvision)} {currency}/j
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[styles.previewLabel, { color: themeColors.textMuted }]}>
                Part Épargne
              </Text>
              <Text style={[styles.previewVal, { color: themeColors.accentCyan }]}>
                {formatMoney(budgetCalc.savingsProvision)} {currency}/j
              </Text>
            </View>
          </View>
        ) : (
          <View style={[styles.previewBox, { backgroundColor: isDark ? 'rgba(37, 80, 159, 0.18)' : 'rgba(30, 77, 161, 0.08)', borderColor: themeColors.borderSubtle }]}>
            <View>
              <Text style={[styles.previewLabel, { color: themeColors.textMuted }]}>
                {cycleBudgetTitleMap[payFrequency]}
              </Text>
              <Text style={[styles.previewVal, { color: themeColors.textPrimary }]}>
                {formatMoney(cycleBudget)} {currency}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[styles.previewLabel, { color: themeColors.textMuted }]}>
                {isWeekend && strategy === 'DYNAMIC_WEIGHT'
                  ? "Aujourd'hui (Week-end x2)"
                  : 'Budget Journalier Estimé'}
              </Text>
              <Text style={[styles.previewVal, { color: isWeekend && strategy === 'DYNAMIC_WEIGHT' ? themeColors.accentViolet : themeColors.accentCyan }]}>
                {formatMoney(dailyRavToday)} {currency}/j
              </Text>
            </View>
          </View>
        )}

        {payFrequency !== 'DAILY' && isWeekend && strategy === 'DYNAMIC_WEIGHT' ? (
          <View style={styles.weekendHintCard}>
            <Text style={styles.weekendHintText}>
              🎉 <Text style={{ fontWeight: '800' }}>Week-end détecté</Text> : Pondération active (w=2.0). Votre budget d'aujourd'hui est de <Text style={{ fontWeight: '800', color: colors.accentViolet }}>{dailyRavToday.toFixed(2)} {currency}</Text> (contre ~{dailyRavWeekday.toFixed(2)} {currency} en semaine).
            </Text>
          </View>
        ) : null}

        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: themeColors.accentEmerald }, isSaving && styles.saveBtnDisabled]}
          onPress={handleSave}
          disabled={isSaving}
          activeOpacity={0.8}
        >
          {isSaving ? (
            <ActivityIndicator color="#FFFFFF" size="small" />
          ) : (
            <Text style={styles.saveBtnText}>💾 Sauvegarder & Recalculer mon Budget</Text>
          )}
        </TouchableOpacity>

        {/* Carte Assistance & Support discrète */}
        <SupportContactBar
          title="Assistance & Support Budgéo"
          whatsappMessage="Bonjour Budgéo, j’ai besoin d’assistance sur mon application."
          compact={false}
          style={{ marginTop: 14, marginBottom: 12 }}
        />
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.bgDeep },
  container: { padding: 20 },
  screenTitle: { fontSize: 24, fontWeight: '800', color: colors.textPrimary, marginBottom: 4 },
  screenSubtitle: { fontSize: 13, color: colors.textSecondary, marginBottom: 16 },
  freqGrid: {
    flexDirection: 'row',
    gap: 6
  },
  freqPill: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3
  },
  freqIcon: { fontSize: 16 },
  freqLabel: { fontSize: 11.5, fontWeight: '800' },
  subOptionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10
  },
  subOptionBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center'
  },
  subOptionText: { fontSize: 11.5, fontWeight: '700' },
  weekdayRow: {
    flexDirection: 'row',
    gap: 5
  },
  weekdayChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center'
  },
  weekdayText: { fontSize: 11.5, fontWeight: '700' },
  workingDaysRow: {
    flexDirection: 'row',
    gap: 8
  },
  workingDayChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center'
  },
  workingDayText: { fontSize: 11.5, fontWeight: '700' },
  rolloverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1
  },
  rolloverTitle: { fontSize: 12.5, fontWeight: '800', marginBottom: 2 },
  rolloverSub: { fontSize: 11, lineHeight: 15 },
  helperNote: {
    fontSize: 11,
    lineHeight: 15,
    marginTop: 6
  },
  provisionBadge: {
    marginTop: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1
  },
  provisionBadgeText: {
    fontSize: 11,
    fontWeight: '700'
  },
  successBanner: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderWidth: 1.5,
    borderColor: '#10B981',
    borderRadius: 16,
    padding: 14,
    marginBottom: 14
  },
  successBannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6
  },
  successBannerIcon: { fontSize: 18, marginRight: 8 },
  successBannerTitle: { fontSize: 14, fontWeight: '800', color: '#10B981', flex: 1 },
  successBannerClose: { fontSize: 16, fontWeight: '700', color: colors.textMuted, paddingHorizontal: 6 },
  successBannerText: { fontSize: 12.5, lineHeight: 18, fontWeight: '500' },
  card: {
    backgroundColor: colors.bgCard,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    padding: 14,
    marginBottom: 12
  },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, marginBottom: 8 },
  input: {
    backgroundColor: colors.bgInput,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: '700',
    padding: 10
  },
  strategyBtn: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    marginBottom: 6
  },
  strategyBtnActive: {
    backgroundColor: 'rgba(139, 92, 246, 0.15)',
    borderWidth: 1,
    borderColor: colors.accentViolet
  },
  strategyText: { fontSize: 12.5, color: colors.textSecondary, fontWeight: '600' },
  strategyTextActive: { color: colors.accentViolet, fontWeight: '700' },
  themeSelectorRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  themeCardOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'transparent'
  },
  themeCardOptionIcon: { fontSize: 22 },
  themeCardOptionTitle: { fontSize: 13, fontWeight: '700' },
  themeCardOptionSub: { fontSize: 10, marginTop: 1 },
  previewBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    marginVertical: 14
  },
  previewLabel: { fontSize: 10.5, fontWeight: '700', textTransform: 'uppercase' },
  previewVal: { fontSize: 19, fontWeight: '800', marginTop: 2 },
  weekendHintCard: {
    backgroundColor: 'rgba(139, 92, 246, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.35)',
    borderRadius: 14,
    padding: 12,
    marginBottom: 14
  },
  weekendHintText: { color: '#DDD6FE', fontSize: 12, lineHeight: 16 },
  saveBtn: {
    backgroundColor: colors.accentEmerald,
    borderRadius: 18,
    padding: 16,
    alignItems: 'center',
    marginBottom: 20
  },
  saveBtnDisabled: { opacity: 0.7 },
  saveBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 15 }
});
