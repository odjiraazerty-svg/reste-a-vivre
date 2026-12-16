import React, { useState, useEffect, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Share,
  Platform,
  Linking,
  AppState
} from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  PASS_CATEGORIES,
  PASS_PLANS,
  FREE_FEATURES,
  PRO_FEATURES,
  PassCategory,
  PassPlanCode,
  PaymentGatewayConfig,
  SubscriptionState,
  SubscriptionService,
  formatPlanPrice,
  resolvePlanCategory
} from '../services/subscription';
import { useTheme } from '../theme/ThemeContext';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import { SupportContactBar } from './SupportContactBar';

interface BudgeoProModalProps {
  visible: boolean;
  onClose: () => void;
  subscription: SubscriptionState;
  currency?: string;
  onSubscriptionChanged: (next: SubscriptionState) => void;
}

export const BudgeoProModal: React.FC<BudgeoProModalProps> = ({
  visible,
  onClose,
  subscription,
  currency = 'FCFA',
  onSubscriptionChanged
}) => {
  const { colors: themeColors, isDark } = useTheme();
  const { bottomOffset, cardBottomPadding, maxModalHeight } = useKeyboardInset();

  const [selectedCategory, setSelectedCategory] = useState<PassCategory>(
    resolvePlanCategory(subscription.lastPlanCode)
  );
  const [selectedPlan, setSelectedPlan] = useState<PassPlanCode>(
    subscription.lastPlanCode || 'PASS_3M'
  );
  const [groupNameInput, setGroupNameInput] = useState('');
  const [showJoinInput, setShowJoinInput] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const [gatewayConfig, setGatewayConfig] = useState<PaymentGatewayConfig>({
    enabled: false,
    provider: 'PREVIEW',
    mode: 'sandbox',
    defaultCountry: 'CI'
  });
  const [pendingCheckout, setPendingCheckout] = useState<{
    sessionId: string;
    transactionRef: string;
    checkoutUrl: string;
    planName: string;
  } | null>(null);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const pollTimerRef = useRef<any>(null);

  useEffect(() => {
    if (visible) {
      const initialPlan = subscription.lastPlanCode || 'PASS_3M';
      setSelectedPlan(initialPlan);
      setSelectedCategory(resolvePlanCategory(initialPlan));
      setGroupNameInput(subscription.group?.name || '');
      setShowJoinInput(false);
      setJoinCodeInput('');
      setFeedback(null);
      SubscriptionService.fetchPaymentConfig().then(setGatewayConfig).catch(() => {});
    } else {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    }
  }, [visible, subscription.lastPlanCode, subscription.group?.name]);

  const verifyPendingPayment = async (silent = false) => {
    if (!pendingCheckout) return;
    if (!silent) setCheckingPayment(true);
    try {
      const res = await SubscriptionService.checkSasPayPaymentStatus(
        pendingCheckout.sessionId || pendingCheckout.transactionRef
      );
      if (res.paid && res.state) {
        if (pollTimerRef.current) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setPendingCheckout(null);
        onSubscriptionChanged(res.state);
        setFeedback({
          text: `🎉 Paiement SasPay confirmé ! Votre ${pendingCheckout.planName} est désormais actif.`
        });
      } else if (res.status === 'FAILED') {
        if (pollTimerRef.current) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setPendingCheckout(null);
        setFeedback({
          text: 'Le paiement SasPay a échoué ou a été annulé. Vous pouvez réessayer.',
          isError: true
        });
      } else if (!silent) {
        setFeedback({
          text: '⏳ Paiement encore en attente de confirmation auprès de SasPay. Réessayez dans quelques secondes.'
        });
      }
    } finally {
      if (!silent) setCheckingPayment(false);
    }
  };

  // Vérification automatique toutes les 4s + au retour sur l'app pendant un paiement SasPay en cours
  useEffect(() => {
    if (!visible || !pendingCheckout) return;

    pollTimerRef.current = setInterval(() => {
      verifyPendingPayment(true);
    }, 4000);

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        verifyPendingPayment(true);
      }
    });

    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      appSub.remove();
    };
  }, [visible, pendingCheckout]);

  const openCheckoutUrl = async (url: string) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    try {
      await Linking.openURL(url);
    } catch {
      setFeedback({ text: 'Impossible d’ouvrir le navigateur de paiement.', isError: true });
    }
  };

  const categoryPlans = PASS_PLANS.filter(p => p.category === selectedCategory);
  const activeCategoryMeta = PASS_CATEGORIES.find(c => c.code === selectedCategory) || PASS_CATEGORIES[0];
  const activePlan = PASS_PLANS.find(p => p.code === selectedPlan) || categoryPlans[1] || categoryPlans[0];

  const expiryStr = subscription.expiresAt
    ? new Date(subscription.expiresAt).toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric'
      })
    : null;

  const handleSelectCategory = (cat: PassCategory) => {
    try { Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {}); } catch {}
    setSelectedCategory(cat);
    const defaultForCat = PASS_PLANS.find(p => p.category === cat && p.durationDays === 90)
      || PASS_PLANS.find(p => p.category === cat);
    if (defaultForCat) {
      setSelectedPlan(defaultForCat.code);
    }
  };

  const handleActivate = async () => {
    if (loading) return;
    setLoading(true);
    setFeedback(null);
    try {
      try { Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {}); } catch {}

      // Si SasPay est configuré sur le serveur -> vrai flux Checkout SasPay (Sandbox ou Live)
      if (gatewayConfig.enabled) {
        const res = await SubscriptionService.startSasPayCheckout({
          planCode: activePlan.code,
          currency,
          country: gatewayConfig.defaultCountry || 'CI',
          groupName: selectedCategory !== 'SOLO' ? groupNameInput : undefined
        });

        if (!res.success || !res.checkoutUrl) {
          setFeedback({
            text: res.error || 'Impossible de démarrer le paiement SasPay.',
            isError: true
          });
          return;
        }

        setPendingCheckout({
          sessionId: res.sessionId || res.transactionRef || '',
          transactionRef: res.transactionRef || '',
          checkoutUrl: res.checkoutUrl,
          planName: activePlan.name
        });

        setFeedback({
          text: gatewayConfig.mode === 'sandbox'
            ? '🧪 Page SasPay Sandbox ouverte ! Utilisez un numéro finissant par 0 pour simuler un succès.'
            : '🔒 Page de paiement SasPay ouverte. Revenez ici une fois le paiement validé.'
        });

        await openCheckoutUrl(res.checkoutUrl);
        return;
      }

      // Sinon : mode aperçu local en attendant l'ajout de la clé SASPAY_API_KEY sur Render
      const result = await SubscriptionService.activatePass(
        activePlan.code,
        currency,
        selectedCategory !== 'SOLO' ? groupNameInput : undefined
      );
      onSubscriptionChanged(result.state);
      setFeedback({ text: `✅ ${result.message}` });
    } finally {
      setLoading(false);
    }
  };

  const handleJoinGroup = async () => {
    if (loading) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await SubscriptionService.joinGroupByCode(joinCodeInput);
      if (res.success && res.state) {
        onSubscriptionChanged(res.state);
        setShowJoinInput(false);
        setJoinCodeInput('');
        setFeedback({ text: `🎉 ${res.message}` });
      } else {
        setFeedback({ text: res.message, isError: true });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleShareInviteCode = async () => {
    if (!subscription.group) return;
    const catLabel = subscription.group.category === 'ENTREPRISE'
      ? 'Entreprise'
      : subscription.group.category === 'COMMUNAUTE'
        ? 'Communauté'
        : 'Famille';
    const msg = `👑 Rejoins notre Pass Budgéo Pro ${catLabel} (${subscription.group.name}) !\n\n1. Ouvre Budgéo\n2. Touche « ⭐ PASSER PRO »\n3. Touche « J'ai un code » et saisis : ${subscription.group.inviteCode}\n\nTon budget reste 100 % privé et personnel.`;

    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(subscription.group.inviteCode);
        setFeedback({ text: `📋 Code ${subscription.group.inviteCode} copié ! Partagez-le à vos membres.` });
        return;
      } catch {}
    }

    try {
      await Share.share({ title: `Invitation Budgéo Pro ${catLabel}`, message: msg });
    } catch {}
  };

  const handleRemoveMember = async (memberId: string) => {
    if (loading) return;
    setLoading(true);
    try {
      const next = await SubscriptionService.removeGroupMember(memberId);
      onSubscriptionChanged(next);
      setFeedback({ text: 'Membre retiré du groupe. Une place a été libérée.' });
    } finally {
      setLoading(false);
    }
  };

  const handleSimulate = async (mode: 'FREE' | 'EXPIRING_SOON' | 'EXPIRED') => {
    if (loading) return;
    setLoading(true);
    setFeedback(null);
    try {
      try { Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {}); } catch {}
      const next = await SubscriptionService.simulateState(mode);
      onSubscriptionChanged(next);
      if (mode === 'FREE') {
        setFeedback({ text: '🧪 Compte basculé en Offre Gratuite (Découverte).' });
      } else if (mode === 'EXPIRING_SOON') {
        setFeedback({ text: '⏳ Simulation J-2 activée : le bandeau de relance J-3 apparaît en haut.' });
      } else {
        setFeedback({ text: '🔔 Simulation Pass expiré activée.' });
      }
    } finally {
      setLoading(false);
    }
  };

  const statusBadgeTitle = subscription.isPro
    ? `${subscription.category === 'FAMILLE' ? '👨‍👩‍👧‍👦 PASS FAMILLE' : subscription.category === 'COMMUNAUTE' ? '🏘️ PASS COMMUNAUTÉ' : subscription.category === 'ENTREPRISE' ? '🏢 PASS ENTREPRISE' : '👑 PASS SOLO'} PRO • ${subscription.daysRemaining}J RESTANT${subscription.daysRemaining > 1 ? 'S' : ''}`
    : '🌱 OFFRE GRATUITE (DÉCOUVERTE)';

  const openEnterpriseQuote = () => {
    const url = 'https://wa.me/2250142958496?text=' + encodeURIComponent(
      'Bonjour Budgéo, nous souhaitons un devis Pass Entreprise sur mesure pour plus de 100 employés.'
    );
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    Linking.openURL(url).catch(() => {});
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.overlay, { paddingBottom: bottomOffset }]}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: themeColors.bgSurface,
              borderColor: isDark ? 'rgba(197, 161, 77, 0.45)' : themeColors.borderSubtle,
              maxHeight: maxModalHeight
            }
          ]}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: cardBottomPadding }}
          >
            {/* En-tête Premium */}
            <View style={styles.header}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <View style={styles.brandRow}>
                  <Text style={styles.crown}>👑</Text>
                  <Text style={[styles.title, { color: themeColors.textPrimary }]}>
                    Pass Budgéo Pro
                  </Text>
                </View>
                <Text style={[styles.subtitle, { color: themeColors.textSecondary }]}>
                  Solo • Famille (10) • Communauté (30) • Entreprise (100) — Sans reconduction forcée
                </Text>
              </View>
              <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
                <Text style={[styles.closeText, { color: themeColors.textSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Statut Actuel */}
            <View
              style={[
                styles.statusCard,
                subscription.isPro
                  ? {
                      backgroundColor: isDark ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5',
                      borderColor: 'rgba(16, 185, 129, 0.4)'
                    }
                  : {
                      backgroundColor: isDark ? 'rgba(37, 80, 159, 0.18)' : '#EFF6FF',
                      borderColor: isDark ? 'rgba(56, 189, 248, 0.35)' : '#BFDBFE'
                    }
              ]}
            >
              <Text style={[styles.statusLabel, { color: subscription.isPro ? '#10B981' : themeColors.accentCyan }]}>
                {statusBadgeTitle}
              </Text>
              <Text style={[styles.statusSub, { color: themeColors.textSecondary }]}>
                {subscription.isPro && expiryStr
                  ? `Valable jusqu’au ${expiryStr}. Un renouvellement cumule automatiquement vos jours restants.`
                  : 'Suivi quotidien, 1 mode de suivi, saisie des dépenses et jauge du jour inclus gratuitement.'}
              </Text>
            </View>

            {feedback ? (
              <View
                style={[
                  styles.feedbackBox,
                  feedback.isError && {
                    backgroundColor: 'rgba(244, 63, 94, 0.15)',
                    borderColor: '#FB7185'
                  }
                ]}
              >
                <Text style={[styles.feedbackText, feedback.isError && { color: '#FB7185' }]}>
                  {feedback.text}
                </Text>
              </View>
            ) : null}

            {/* Carte Mon Groupe actif (si Pass Famille ou Communauté actif) */}
            {subscription.isPro && subscription.group ? (
              <View
                style={[
                  styles.groupActiveCard,
                  {
                    backgroundColor: isDark ? 'rgba(197, 161, 77, 0.1)' : '#FFFBEB',
                    borderColor: 'rgba(197, 161, 77, 0.45)'
                  }
                ]}
              >
                <View style={styles.groupHeaderRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.groupTitle, { color: themeColors.textPrimary }]}>
                      {subscription.group.category === 'ENTREPRISE'
                        ? '🏢'
                        : subscription.group.category === 'COMMUNAUTE'
                          ? '🏘️'
                          : '👨‍👩‍👧‍👦'}{' '}
                      {subscription.group.name}
                    </Text>
                    <Text style={[styles.groupMeta, { color: themeColors.textSecondary }]}>
                      {`${subscription.group.memberCount} / ${subscription.group.maxMembers} ${
                        subscription.group.category === 'ENTREPRISE' ? 'employés actifs' : 'membres actifs'
                      }`}
                    </Text>
                  </View>
                  <View style={styles.rolePill}>
                    <Text style={styles.rolePillText}>
                      {subscription.group.role === 'OWNER' ? 'Gestionnaire' : 'Membre'}
                    </Text>
                  </View>
                </View>

                <View
                  style={[
                    styles.inviteCodeBox,
                    { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }
                  ]}
                >
                  <View>
                    <Text style={[styles.inviteCodeLabel, { color: themeColors.textMuted }]}>
                      CODE D’INVITATION PRIVÉ
                    </Text>
                    <Text style={styles.inviteCodeValue}>{subscription.group.inviteCode}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.shareCodeBtn}
                    onPress={handleShareInviteCode}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.shareCodeBtnText}>📤 Partager</Text>
                  </TouchableOpacity>
                </View>

                {subscription.group.members.length > 0 ? (
                  <View style={styles.membersList}>
                    {subscription.group.members.map(m => (
                      <View
                        key={m.id}
                        style={[styles.memberRow, { borderTopColor: themeColors.borderSubtle }]}
                      >
                        <Text style={[styles.memberName, { color: themeColors.textPrimary }]}>
                          {m.role === 'OWNER' ? '👑 ' : '• '}
                          {m.displayName}
                        </Text>
                        {subscription.group?.role === 'OWNER' && m.role !== 'OWNER' ? (
                          <TouchableOpacity onPress={() => handleRemoveMember(m.id)}>
                            <Text style={styles.removeMemberText}>Retirer</Text>
                          </TouchableOpacity>
                        ) : (
                          <Text style={[styles.memberRoleSub, { color: themeColors.textMuted }]}>
                            {m.role === 'OWNER' ? 'Titulaire' : 'Pro actif'}
                          </Text>
                        )}
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* Sélecteur de Catégorie en grille 2x2 : SOLO | FAMILLE (10) | COMMUNAUTÉ (11–30) | ENTREPRISE (31–100) */}
            <Text style={[styles.sectionTitle, { color: themeColors.textSecondary }]}>
              1. CHOISISSEZ VOTRE FORMULE
            </Text>
            <View style={styles.categoryTabsRow}>
              {PASS_CATEGORIES.map(cat => {
                const active = selectedCategory === cat.code;
                return (
                  <TouchableOpacity
                    key={cat.code}
                    style={[
                      styles.categoryTab,
                      {
                        backgroundColor: active
                          ? '#25509F'
                          : themeColors.bgCard,
                        borderColor: active ? '#C5A14D' : themeColors.borderSubtle
                      }
                    ]}
                    onPress={() => handleSelectCategory(cat.code)}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.categoryIcon}>{cat.icon}</Text>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.categoryLabel,
                          { color: active ? '#FFFFFF' : themeColors.textPrimary }
                        ]}
                        numberOfLines={1}
                      >
                        {cat.label}
                      </Text>
                      <Text
                        style={[
                          styles.categoryCap,
                          { color: active ? '#FDE68A' : themeColors.textMuted }
                        ]}
                        numberOfLines={1}
                      >
                        {cat.shortCap}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Encadré explicatif de la catégorie sélectionnée */}
            <View
              style={[
                styles.catInfoBox,
                {
                  backgroundColor: isDark ? 'rgba(37, 80, 159, 0.14)' : '#F4F7FC',
                  borderColor: isDark ? 'rgba(56, 189, 248, 0.25)' : '#D1DEF2'
                }
              ]}
            >
              <Text style={[styles.catInfoHeadline, { color: themeColors.textPrimary }]}>
                {activeCategoryMeta.icon} {activeCategoryMeta.headline}
              </Text>
              <Text style={[styles.catInfoDesc, { color: themeColors.textSecondary }]}>
                {activeCategoryMeta.description}
              </Text>

              {selectedCategory !== 'SOLO' ? (
                <TextInput
                  style={[
                    styles.groupNameInput,
                    {
                      backgroundColor: themeColors.bgInput,
                      borderColor: themeColors.borderSubtle,
                      color: themeColors.textPrimary
                    }
                  ]}
                  value={groupNameInput}
                  onChangeText={setGroupNameInput}
                  placeholder={
                    selectedCategory === 'FAMILLE'
                      ? 'Nom de votre famille (ex: Famille Kouassi)'
                      : selectedCategory === 'ENTREPRISE'
                        ? 'Nom de votre entreprise (ex: Société IvoireTech)'
                        : 'Nom de votre communauté (ex: Coopérative Espoir)'
                  }
                  placeholderTextColor={themeColors.textMuted}
                />
              ) : null}

              {selectedCategory === 'ENTREPRISE' ? (
                <TouchableOpacity
                  style={[
                    styles.enterpriseQuoteBtn,
                    {
                      backgroundColor: isDark ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5',
                      borderColor: 'rgba(16, 185, 129, 0.45)'
                    }
                  ]}
                  onPress={openEnterpriseQuote}
                  activeOpacity={0.82}
                >
                  <Text style={styles.enterpriseQuoteText}>
                    💬 +100 employés ? Devis sur mesure via WhatsApp →
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Choix de la Durée (1 mois / 3 mois / 1 an) */}
            <Text style={[styles.sectionTitle, { color: themeColors.textSecondary }]}>
              2. CHOISISSEZ LA DURÉE DU PASS
            </Text>

            {categoryPlans.map(plan => {
              const isSelected = activePlan.code === plan.code;
              const priceLabel = formatPlanPrice(plan, currency);

              return (
                <TouchableOpacity
                  key={plan.code}
                  style={[
                    styles.planCard,
                    {
                      backgroundColor: isSelected
                        ? (isDark ? 'rgba(197, 161, 77, 0.16)' : '#FEF9E7')
                        : themeColors.bgCard,
                      borderColor: isSelected ? '#C5A14D' : themeColors.borderSubtle,
                      borderWidth: isSelected ? 2 : 1
                    }
                  ]}
                  onPress={() => {
                    try { Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {}); } catch {}
                    setSelectedPlan(plan.code);
                  }}
                  activeOpacity={0.85}
                >
                  <View style={styles.planTopRow}>
                    <View style={styles.planRadioRow}>
                      <View style={[styles.radioOuter, isSelected && styles.radioOuterActive]}>
                        {isSelected ? <View style={styles.radioInner} /> : null}
                      </View>
                      <Text style={[styles.planName, { color: themeColors.textPrimary }]}>
                        {plan.name}
                      </Text>
                      {plan.badge ? (
                        <View style={styles.planBadge}>
                          <Text style={styles.planBadgeText}>{plan.badge}</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={[styles.planPrice, { color: isSelected ? '#C5A14D' : themeColors.textPrimary }]}>
                      {priceLabel}
                    </Text>
                  </View>

                  <View style={styles.planBottomRow}>
                    <Text style={[styles.planSub, { color: themeColors.textSecondary }]}>
                      {plan.subtitle}
                    </Text>
                    {plan.savingsLabel && currency === 'FCFA' ? (
                      <Text style={styles.planSavings}>{plan.savingsLabel}</Text>
                    ) : null}
                  </View>
                </TouchableOpacity>
              );
            })}

            {/* Panneau de paiement SasPay en attente de confirmation */}
            {pendingCheckout ? (
              <View
                style={[
                  styles.pendingPayBox,
                  {
                    backgroundColor: isDark ? 'rgba(37, 80, 159, 0.22)' : '#EFF6FF',
                    borderColor: '#38BDF8'
                  }
                ]}
              >
                <Text style={[styles.pendingPayTitle, { color: themeColors.textPrimary }]}>
                  ⏳ Paiement SasPay en cours ({pendingCheckout.planName})
                </Text>
                <Text style={[styles.pendingPaySub, { color: themeColors.textSecondary }]}>
                  Validez votre paiement sur la page SasPay (Wave, Orange Money, MTN, Moov ou Carte). Budgéo détecte automatiquement la confirmation.
                </Text>
                <View style={styles.pendingPayActions}>
                  <TouchableOpacity
                    style={[styles.pendingVerifyBtn, checkingPayment && { opacity: 0.6 }]}
                    onPress={() => verifyPendingPayment(false)}
                    disabled={checkingPayment}
                  >
                    {checkingPayment ? (
                      <ActivityIndicator color="#072152" size="small" />
                    ) : (
                      <Text style={styles.pendingVerifyText}>✅ Vérifier le paiement</Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.pendingReopenBtn, { borderColor: themeColors.borderSubtle }]}
                    onPress={() => openCheckoutUrl(pendingCheckout.checkoutUrl)}
                  >
                    <Text style={[styles.pendingReopenText, { color: themeColors.accentCyan }]}>
                      🔗 Rouvrir SasPay
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}

            {/* Notice passerelle SasPay */}
            <View
              style={[
                styles.gatewayNotice,
                {
                  backgroundColor: gatewayConfig.enabled
                    ? (isDark ? 'rgba(16, 185, 129, 0.1)' : '#ECFDF5')
                    : (isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC'),
                  borderColor: gatewayConfig.enabled
                    ? 'rgba(16, 185, 129, 0.35)'
                    : themeColors.borderSubtle
                }
              ]}
            >
              <Text style={[styles.gatewayNoticeText, { color: themeColors.textSecondary }]}>
                {gatewayConfig.enabled
                  ? (gatewayConfig.mode === 'sandbox'
                      ? '🧪 Paiement SasPay actif en MODE SANDBOX (Test) : Wave, Orange Money, MTN, Moov & Carte. Utilisez un numéro finissant par 0 pour un succès simulé.'
                      : '🔒 Paiement 100 % sécurisé via SasPay : Wave, Orange Money, MTN MoMo, Moov Money & Carte bancaire. Aucun prélèvement automatique.')
                  : '🔌 Module SasPay prêt ! Ajoutez SASPAY_API_KEY sur Render pour activer le paiement en ligne. En attendant, le mode aperçu reste disponible.'}
              </Text>
            </View>

            {/* Bouton principal */}
            <TouchableOpacity
              style={[styles.ctaBtn, loading && { opacity: 0.6 }]}
              onPress={handleActivate}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color="#072152" size="small" />
              ) : (
                <>
                  <Text style={styles.ctaText}>
                    {gatewayConfig.enabled
                      ? `💳 Payer ${formatPlanPrice(activePlan, currency)} via SasPay${gatewayConfig.mode === 'sandbox' ? ' (Test)' : ''}`
                      : subscription.isPro
                        ? `🔄 Activer / Prolonger ${activePlan.name} (+${activePlan.durationDays}j)`
                        : `👑 Activer ${activePlan.name} (${formatPlanPrice(activePlan, currency)})`}
                  </Text>
                  <Text style={styles.ctaSub}>
                    {gatewayConfig.enabled
                      ? `${activePlan.name} • ${activePlan.membersLabel} • Sans reconduction forcée`
                      : `${activePlan.membersLabel} • Mode aperçu sans prélèvement`}
                  </Text>
                </>
              )}
            </TouchableOpacity>

            {/* Rejoindre un groupe via code d'invitation */}
            <View style={[styles.joinSection, { borderColor: themeColors.borderSubtle }]}>
              <TouchableOpacity
                style={styles.joinToggleBtn}
                onPress={() => setShowJoinInput(prev => !prev)}
                activeOpacity={0.8}
              >
                <Text style={[styles.joinToggleText, { color: themeColors.accentCyan }]}>
                  🎟️ J’ai un code Famille, Communauté ou Entreprise
                </Text>
                <Text style={{ color: themeColors.textMuted, fontWeight: '800' }}>
                  {showJoinInput ? '▲' : '▼'}
                </Text>
              </TouchableOpacity>

              {showJoinInput ? (
                <View style={styles.joinInputRow}>
                  <TextInput
                    style={[
                      styles.joinInput,
                      {
                        backgroundColor: themeColors.bgInput,
                        borderColor: themeColors.borderSubtle,
                        color: themeColors.textPrimary
                      }
                    ]}
                    value={joinCodeInput}
                    onChangeText={setJoinCodeInput}
                    placeholder="Ex: FAM-8K4P2Q, COM-9X3M7R ou ENT-4B7T2W"
                    placeholderTextColor={themeColors.textMuted}
                    autoCapitalize="characters"
                  />
                  <TouchableOpacity
                    style={[styles.joinSubmitBtn, loading && { opacity: 0.6 }]}
                    onPress={handleJoinGroup}
                    disabled={loading}
                  >
                    <Text style={styles.joinSubmitText}>Rejoindre</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>

            {/* Comparatif rapide Gratuit vs Pro */}
            <View style={styles.compareGrid}>
              <View style={[styles.compareCol, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}>
                <Text style={[styles.compareTitle, { color: themeColors.textMuted }]}>
                  🌱 GRATUIT (DÉCOUVERTE)
                </Text>
                {FREE_FEATURES.map((f, i) => (
                  <Text key={i} style={[styles.compareItem, { color: themeColors.textSecondary }]}>
                    • {f}
                  </Text>
                ))}
              </View>

              <View
                style={[
                  styles.compareCol,
                  {
                    backgroundColor: isDark ? 'rgba(197, 161, 77, 0.08)' : '#FFFBEB',
                    borderColor: 'rgba(197, 161, 77, 0.35)'
                  }
                ]}
              >
                <Text style={[styles.compareTitle, { color: '#C5A14D' }]}>
                  👑 CHAQUE MEMBRE PRO DÉBLOQUE
                </Text>
                {PRO_FEATURES.map((f, i) => (
                  <Text key={i} style={[styles.compareItem, { color: themeColors.textPrimary }]}>
                    ✓ {f}
                  </Text>
                ))}
              </View>
            </View>

            {/* Assistance Pass Solo / Famille / Communauté / Entreprise */}
            <SupportContactBar
              title="Question sur un Pass ou devis Entreprise ?"
              whatsappMessage="Bonjour Budgéo, j’ai une question concernant les Pass Budgéo Pro (Solo, Famille, Communauté ou Entreprise)."
              compact
              style={{ marginBottom: 12 }}
            />

            {/* Barre de simulation rapide (masquée en production Live SasPay) */}
            {!(gatewayConfig.enabled && gatewayConfig.mode === 'live') ? (
              <View style={[styles.simBox, { borderTopColor: themeColors.borderSubtle }]}>
                <Text style={[styles.simLabel, { color: themeColors.textMuted }]}>
                  🧪 SIMULER UN ÉTAT ({gatewayConfig.enabled ? 'SANDBOX' : 'APERÇU'})
                </Text>
                <View style={styles.simRow}>
                  <TouchableOpacity
                    style={[styles.simBtn, { backgroundColor: themeColors.bgCard, borderColor: themeColors.borderSubtle }]}
                    onPress={() => handleSimulate('FREE')}
                  >
                    <Text style={[styles.simBtnText, { color: themeColors.textSecondary }]}>Gratuit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.simBtn, { backgroundColor: themeColors.bgCard, borderColor: 'rgba(197, 161, 77, 0.45)' }]}
                    onPress={() => handleSimulate('EXPIRING_SOON')}
                  >
                    <Text style={[styles.simBtnText, { color: '#C5A14D' }]}>Relance J-2</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.simBtn, { backgroundColor: themeColors.bgCard, borderColor: 'rgba(244, 63, 94, 0.4)' }]}
                    onPress={() => handleSimulate('EXPIRED')}
                  >
                    <Text style={[styles.simBtnText, { color: '#FB7185' }]}>Expiré</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(5, 10, 24, 0.88)',
    justifyContent: 'flex-end'
  },
  card: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 18,
    paddingHorizontal: 18,
    paddingBottom: 0,
    borderWidth: 1.5
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  crown: { fontSize: 18 },
  title: { fontSize: 19, fontWeight: '900' },
  subtitle: { fontSize: 11, marginTop: 2 },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  closeText: { fontSize: 13, fontWeight: '800' },
  statusCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 12
  },
  statusLabel: { fontSize: 11, fontWeight: '900', letterSpacing: 0.4 },
  statusSub: { fontSize: 11.5, marginTop: 3, lineHeight: 16 },
  feedbackBox: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderWidth: 1,
    borderColor: '#10B981',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12
  },
  feedbackText: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center'
  },
  groupActiveCard: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 12,
    marginBottom: 14
  },
  groupHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    gap: 8
  },
  groupTitle: { fontSize: 14, fontWeight: '800' },
  groupMeta: { fontSize: 11, marginTop: 2 },
  rolePill: {
    backgroundColor: 'rgba(197, 161, 77, 0.22)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: '#C5A14D'
  },
  rolePillText: { color: '#C5A14D', fontSize: 10, fontWeight: '800' },
  inviteCodeBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10
  },
  inviteCodeLabel: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.5 },
  inviteCodeValue: { fontSize: 16, fontWeight: '900', color: '#C5A14D', letterSpacing: 1, marginTop: 2 },
  shareCodeBtn: {
    backgroundColor: '#25509F',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10
  },
  shareCodeBtnText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },
  membersList: { marginTop: 10 },
  memberRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderTopWidth: 1
  },
  memberName: { fontSize: 12, fontWeight: '700' },
  memberRoleSub: { fontSize: 10.5, fontWeight: '600' },
  removeMemberText: { color: '#FB7185', fontSize: 11, fontWeight: '800' },
  sectionTitle: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginBottom: 8
  },
  categoryTabsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 7,
    marginBottom: 10
  },
  categoryTab: {
    width: '48.6%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 13,
    borderWidth: 1.5,
    paddingVertical: 8,
    paddingHorizontal: 10
  },
  categoryIcon: { fontSize: 18 },
  categoryLabel: { fontSize: 12, fontWeight: '800' },
  categoryCap: { fontSize: 10, fontWeight: '700', marginTop: 1 },
  enterpriseQuoteBtn: {
    marginTop: 8,
    borderRadius: 9,
    borderWidth: 1,
    paddingVertical: 7,
    paddingHorizontal: 10,
    alignItems: 'center'
  },
  enterpriseQuoteText: {
    color: '#10B981',
    fontSize: 11,
    fontWeight: '800'
  },
  catInfoBox: {
    borderRadius: 13,
    borderWidth: 1,
    padding: 11,
    marginBottom: 12
  },
  catInfoHeadline: { fontSize: 12.5, fontWeight: '800', marginBottom: 3 },
  catInfoDesc: { fontSize: 11.5, lineHeight: 16 },
  groupNameInput: {
    marginTop: 9,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    fontSize: 12.5
  },
  planCard: {
    borderRadius: 16,
    padding: 13,
    marginBottom: 9
  },
  planTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6
  },
  planRadioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 1,
    flexWrap: 'wrap'
  },
  radioOuter: {
    width: 17,
    height: 17,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#64748B',
    alignItems: 'center',
    justifyContent: 'center'
  },
  radioOuterActive: { borderColor: '#C5A14D' },
  radioInner: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#C5A14D' },
  planName: { fontSize: 13.5, fontWeight: '800' },
  planBadge: {
    backgroundColor: '#C5A14D',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6
  },
  planBadgeText: { color: '#072152', fontSize: 9, fontWeight: '900' },
  planPrice: { fontSize: 14.5, fontWeight: '900' },
  planBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 5,
    paddingLeft: 24,
    gap: 6
  },
  planSub: { fontSize: 11, flex: 1 },
  planSavings: { color: '#10B981', fontSize: 10.5, fontWeight: '800' },
  gatewayNotice: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    marginTop: 4,
    marginBottom: 12
  },
  gatewayNoticeText: { fontSize: 11, lineHeight: 15.5 },
  pendingPayBox: {
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 12,
    marginBottom: 12
  },
  pendingPayTitle: {
    fontSize: 13,
    fontWeight: '800',
    marginBottom: 4
  },
  pendingPaySub: {
    fontSize: 11.5,
    lineHeight: 16,
    marginBottom: 10
  },
  pendingPayActions: {
    flexDirection: 'row',
    gap: 8
  },
  pendingVerifyBtn: {
    flex: 1,
    backgroundColor: '#10B981',
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center'
  },
  pendingVerifyText: {
    color: '#072152',
    fontSize: 12,
    fontWeight: '900'
  },
  pendingReopenBtn: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  pendingReopenText: {
    fontSize: 12,
    fontWeight: '800'
  },
  ctaBtn: {
    backgroundColor: '#C5A14D',
    borderRadius: 15,
    paddingVertical: 13,
    paddingHorizontal: 14,
    alignItems: 'center',
    marginBottom: 12,
    shadowColor: '#C5A14D',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 5
  },
  ctaText: { color: '#072152', fontSize: 13.5, fontWeight: '900', textAlign: 'center' },
  ctaSub: { color: '#1E293B', fontSize: 10.5, fontWeight: '700', marginTop: 2 },
  joinSection: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 11,
    marginBottom: 12
  },
  joinToggleBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  joinToggleText: { fontSize: 12, fontWeight: '800', flex: 1, marginRight: 8 },
  joinInputRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10
  },
  joinInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12.5,
    fontWeight: '700'
  },
  joinSubmitBtn: {
    backgroundColor: '#25509F',
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
    alignItems: 'center'
  },
  joinSubmitText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  compareGrid: { gap: 8, marginBottom: 14 },
  compareCol: { borderRadius: 14, borderWidth: 1, padding: 11 },
  compareTitle: { fontSize: 10, fontWeight: '900', letterSpacing: 0.5, marginBottom: 6 },
  compareItem: { fontSize: 11.5, lineHeight: 17 },
  simBox: { borderTopWidth: 1, paddingTop: 12 },
  simLabel: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.5, marginBottom: 8, textAlign: 'center' },
  simRow: { flexDirection: 'row', gap: 8 },
  simBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center'
  },
  simBtnText: { fontSize: 11.5, fontWeight: '800' }
});
