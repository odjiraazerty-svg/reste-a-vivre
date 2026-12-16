import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
  StatusBar as RNStatusBar
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { SupervisionScreen } from './src/screens/SupervisionScreen';
import { CalibrationScreen } from './src/screens/CalibrationScreen';
import { AiAuditScreen } from './src/screens/AiAuditScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { AuthScreen } from './src/screens/AuthScreen';
import { StorageService, StoredUser } from './src/services/storage';
import { ApiService } from './src/services/api';
import { SubscriptionService, SubscriptionState, computeLocalSubscriptionState } from './src/services/subscription';
import { BudgeoProModal } from './src/components/BudgeoProModal';
import { RenewalBanner } from './src/components/RenewalBanner';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
import { colors } from './src/theme/colors';

const isWeb = Platform.OS === 'web';
const STATUSBAR_HEIGHT = isWeb ? 0 : (Platform.OS === 'android' ? Math.max(RNStatusBar.currentHeight || 0, 38) : 44);

function MobileSimulatorWrapper({ children, themeColors, isDark }: { children: React.ReactNode; themeColors: any; isDark: boolean }) {
  if (!isWeb) {
    return <View style={[styles.rootContainer, { backgroundColor: themeColors.bgDeep }]}>{children}</View>;
  }

  return (
    <View style={styles.webBackdrop}>
      {/* Chassis smartphone moderne */}
      <View style={[
        styles.phoneChassis,
        {
          backgroundColor: themeColors.bgDeep,
          borderColor: isDark ? '#1F293D' : '#CBD5E1'
        }
      ]}>
        {/* Dynamic Island */}
        <View style={styles.islandRow}>
          <View style={styles.dynamicIsland} />
        </View>

        {/* Écran du smartphone */}
        <View style={[styles.phoneScreen, { backgroundColor: themeColors.bgDeep }]}>
          {children}
        </View>
      </View>
    </View>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <MainApp />
    </ThemeProvider>
  );
}

function MainApp() {
  const { theme, colors: themeColors, isDark, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<'DASH' | 'SUPERVISION' | 'SETTINGS' | 'AUDIT' | 'HISTORY'>('DASH');
  const [currentUser, setCurrentUser] = useState<StoredUser | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [subscription, setSubscription] = useState<SubscriptionState>(() => computeLocalSubscriptionState({}));
  const [proModalVisible, setProModalVisible] = useState(false);
  const [renewalBannerDismissed, setRenewalBannerDismissed] = useState(false);

  useEffect(() => {
    const unsub = SubscriptionService.subscribe((next) => {
      setSubscription(next);
      if (next.isExpiringSoon || next.isExpired) {
        setRenewalBannerDismissed(false);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    // Vérification de la session enregistrée sur le smartphone
    const initAuth = async () => {
      try {
        const storedUser = await StorageService.getCurrentUser();
        const storedToken = await StorageService.getAuthToken();
        if (storedUser && storedToken) {
          ApiService.setAuthToken(storedToken);
          setCurrentUser(storedUser);
          const localSub = await SubscriptionService.getLocalState();
          setSubscription(localSub);
          SubscriptionService.syncFromRemote().then(setSubscription).catch(() => {});
        } else {
          setCurrentUser(null);
        }
      } catch (e) {
        console.warn('Erreur initialisation session:', e);
        setCurrentUser(null);
      } finally {
        setIsInitializing(false);
      }
    };

    initAuth();
  }, []);

  const handleLogout = async () => {
    await StorageService.resetAllStorage();
    await SubscriptionService.clearLocalState();
    await ApiService.logout();
    setCurrentUser(null);
  };

  const handleThemeToggle = () => {
    try {
      Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
    } catch (e) { }
    toggleTheme();
  };

  // Écran de chargement initial
  if (isInitializing) {
    return (
      <MobileSimulatorWrapper themeColors={themeColors} isDark={isDark}>
        <View style={[styles.rootContainer, styles.center, { backgroundColor: themeColors.bgDeep }]}>
          <StatusBar style={isDark ? 'light' : 'dark'} />
          <ActivityIndicator size="large" color={themeColors.accentEmerald} />
        </View>
      </MobileSimulatorWrapper>
    );
  }

  // Si non authentifié, afficher le formulaire de connexion / création de compte
  if (!currentUser) {
    return (
      <MobileSimulatorWrapper themeColors={themeColors} isDark={isDark}>
        <StatusBar style={isDark ? 'light' : 'dark'} translucent={false} backgroundColor={themeColors.bgDeep} />
        <AuthScreen
          onAuthSuccess={async (user) => {
            setCurrentUser(user);
            const localSub = await SubscriptionService.getLocalState();
            setSubscription(localSub);
            SubscriptionService.syncFromRemote().then(setSubscription).catch(() => {});
          }}
        />
      </MobileSimulatorWrapper>
    );
  }

  // Utilisateur connecté : affichage de l'application principale
  return (
    <MobileSimulatorWrapper themeColors={themeColors} isDark={isDark}>
      <StatusBar style={isDark ? 'light' : 'dark'} translucent={false} backgroundColor={themeColors.bgDeep} />

      {/* Barre supérieure utilisateur avec sélecteur de thème & bouton déconnexion */}
      <View style={[
        styles.userBar,
        {
          backgroundColor: isDark ? 'rgba(0, 0, 0, 0.45)' : '#FFFFFF',
          borderBottomColor: themeColors.borderSubtle
        }
      ]}>
        <View style={styles.userInfo}>
          <Text style={[styles.userEmail, { color: themeColors.textPrimary }]} numberOfLines={1}>
            {currentUser.username ? `@${currentUser.username}` : currentUser.email}
          </Text>
          <TouchableOpacity
            style={[
              styles.proHeaderBadge,
              subscription.isPro
                ? { backgroundColor: 'rgba(197, 161, 77, 0.22)', borderColor: '#C5A14D' }
                : { backgroundColor: 'rgba(37, 80, 159, 0.22)', borderColor: 'rgba(197, 161, 77, 0.55)' }
            ]}
            onPress={() => setProModalVisible(true)}
            activeOpacity={0.8}
          >
            <Text style={[styles.proHeaderBadgeText, { color: subscription.isPro ? '#C5A14D' : '#FDE68A' }]}>
              {subscription.isPro
                ? `${subscription.category === 'FAMILLE' ? '👨‍👩‍👧‍👦 FAMILLE' : subscription.category === 'COMMUNAUTE' ? '🏘️ COMM.' : subscription.category === 'ENTREPRISE' ? '🏢 ENT.' : '👑 SOLO'} • ${subscription.daysRemaining}j`
                : '⭐ PASSER PRO'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Sélecteur de Thème Rapide (Fond Blanc / Nuit) */}
        <TouchableOpacity
          style={[
            styles.themeToggleBtn,
            {
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)',
              borderColor: themeColors.borderSubtle
            }
          ]}
          onPress={handleThemeToggle}
          activeOpacity={0.7}
          accessibilityLabel="Changer de thème"
        >
          <Text style={styles.themeToggleIcon}>{isDark ? '☀️' : '🌙'}</Text>
          <Text style={[styles.themeToggleLabel, { color: themeColors.textPrimary }]}>
            {isDark ? 'Blanc' : 'Nuit'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
          <Text style={styles.logoutText}>Déconnexion</Text>
        </TouchableOpacity>
      </View>

      {/* Relance douce J-3 avant expiration ou Pass expiré (renouvelable en 2 clics) */}
      <RenewalBanner
        subscription={subscription}
        dismissed={renewalBannerDismissed}
        onDismiss={() => setRenewalBannerDismissed(true)}
        onRenewPress={() => setProModalVisible(true)}
      />

      {/* Contenu de l'écran actif */}
      <View style={styles.content}>
        {activeTab === 'DASH' && (
          <DashboardScreen
            currentUser={currentUser}
            isPro={subscription.isPro}
            onOpenProModal={() => setProModalVisible(true)}
            onOpenSupervision={() => setActiveTab('SUPERVISION')}
          />
        )}
        {activeTab === 'SUPERVISION' && (
          <SupervisionScreen
            currentUser={currentUser}
            isPro={subscription.isPro}
            onOpenProModal={() => setProModalVisible(true)}
            onNavigate={(tab) => setActiveTab(tab)}
          />
        )}
        {activeTab === 'SETTINGS' && <CalibrationScreen currentUser={currentUser} />}
        {activeTab === 'AUDIT' && (
          <AiAuditScreen
            currentUser={currentUser}
            isPro={subscription.isPro}
            onOpenProModal={() => setProModalVisible(true)}
            onBackToDashboard={() => setActiveTab('DASH')}
          />
        )}
        {activeTab === 'HISTORY' && (
          <HistoryScreen
            currentUser={currentUser}
            isPro={subscription.isPro}
            onOpenProModal={() => setProModalVisible(true)}
          />
        )}
      </View>

      {/* Barre de Navigation Inférieure (Dock Tabs) */}
      <View style={[
        styles.dock,
        {
          backgroundColor: isDark ? 'rgba(14, 19, 31, 0.98)' : '#FFFFFF',
          borderTopColor: themeColors.borderSubtle
        }
      ]}>
        <TouchableOpacity
          style={[styles.dockBtn, activeTab === 'DASH' && styles.dockBtnActive]}
          onPress={() => setActiveTab('DASH')}
        >
          <Text style={styles.dockIcon}>📊</Text>
          <Text style={[
            styles.dockLabel,
            { color: activeTab === 'DASH' ? themeColors.accentEmerald : themeColors.textMuted },
            activeTab === 'DASH' && styles.dockLabelActive
          ]}>Budgéo</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.dockBtn, activeTab === 'SUPERVISION' && styles.dockBtnActive]}
          onPress={() => setActiveTab('SUPERVISION')}
        >
          <Text style={styles.dockIcon}>📈</Text>
          <Text style={[
            styles.dockLabel,
            { color: activeTab === 'SUPERVISION' ? themeColors.accentEmerald : themeColors.textMuted },
            activeTab === 'SUPERVISION' && styles.dockLabelActive
          ]}>{subscription.isPro ? 'Tableau' : 'Tableau 👑'}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.dockBtn, activeTab === 'SETTINGS' && styles.dockBtnActive]}
          onPress={() => setActiveTab('SETTINGS')}
        >
          <Text style={styles.dockIcon}>⚖️</Text>
          <Text style={[
            styles.dockLabel,
            { color: activeTab === 'SETTINGS' ? themeColors.accentEmerald : themeColors.textMuted },
            activeTab === 'SETTINGS' && styles.dockLabelActive
          ]}>Flux</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.dockBtn, activeTab === 'AUDIT' && styles.dockBtnActive]}
          onPress={() => setActiveTab('AUDIT')}
        >
          <Text style={styles.dockIcon}>💡</Text>
          <Text style={[
            styles.dockLabel,
            { color: activeTab === 'AUDIT' ? themeColors.accentEmerald : themeColors.textMuted },
            activeTab === 'AUDIT' && styles.dockLabelActive
          ]}>{subscription.isPro ? 'Audit IA' : 'Audit 👑'}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.dockBtn, activeTab === 'HISTORY' && styles.dockBtnActive]}
          onPress={() => setActiveTab('HISTORY')}
        >
          <Text style={styles.dockIcon}>📜</Text>
          <Text style={[
            styles.dockLabel,
            { color: activeTab === 'HISTORY' ? themeColors.accentEmerald : themeColors.textMuted },
            activeTab === 'HISTORY' && styles.dockLabelActive
          ]}>Activité</Text>
        </TouchableOpacity>
      </View>
      {/* Modal Global Pass Budgéo Pro */}
      <BudgeoProModal
        visible={proModalVisible}
        onClose={() => setProModalVisible(false)}
        subscription={subscription}
        currency={currentUser?.currency || 'FCFA'}
        onSubscriptionChanged={(next) => {
          setSubscription(next);
          if (next.isPro) {
            ApiService.hydrateFromRemote().catch(() => {});
          }
        }}
      />
    </MobileSimulatorWrapper>
  );
}

const styles = StyleSheet.create({
  webBackdrop: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: '#05070E',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 10
  },
  phoneChassis: {
    width: '100%',
    maxWidth: 420,
    height: '100%',
    maxHeight: 890,
    borderRadius: 44,
    borderWidth: 8,
    overflow: 'hidden',
    position: 'relative',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 25 },
    shadowOpacity: 0.8,
    shadowRadius: 35,
    elevation: 30
  },
  islandRow: {
    position: 'absolute',
    top: 10,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 9999
  },
  dynamicIsland: {
    width: 90,
    height: 20,
    backgroundColor: '#000000',
    borderRadius: 12
  },
  phoneScreen: {
    flex: 1,
    width: '100%',
    height: '100%',
    paddingTop: 14
  },
  rootContainer: {
    flex: 1,
    backgroundColor: colors.bgDeep,
    paddingTop: STATUSBAR_HEIGHT
  },
  center: {
    justifyContent: 'center',
    alignItems: 'center'
  },
  userBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle
  },
  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    marginRight: 10
  },
  userEmail: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1
  },
  userBadge: {
    color: colors.accentEmerald,
    fontSize: 9.5,
    fontWeight: '800',
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6
  },
  proHeaderBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 99,
    borderWidth: 1
  },
  proHeaderBadgeText: {
    fontSize: 9.5,
    fontWeight: '900',
    letterSpacing: 0.3
  },
  logoutBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.25)'
  },
  logoutText: {
    color: '#F87171',
    fontSize: 11,
    fontWeight: '700'
  },
  themeToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    marginRight: 8
  },
  themeToggleIcon: {
    fontSize: 13
  },
  themeToggleLabel: {
    fontSize: 11,
    fontWeight: '700'
  },
  content: {
    flex: 1
  },
  dock: {
    height: Platform.OS === 'android' ? 88 : 70,
    backgroundColor: 'rgba(14, 19, 31, 0.98)',
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'flex-start',
    paddingTop: 8,
    paddingBottom: Platform.OS === 'android' ? 26 : 10
  },
  dockBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  dockBtnActive: {},
  dockIcon: {
    fontSize: 20,
    marginBottom: 2
  },
  dockLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted
  },
  dockLabelActive: {
    color: colors.accentEmerald,
    fontWeight: '700'
  }
});
