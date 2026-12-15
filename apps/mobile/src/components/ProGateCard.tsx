import React from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, SafeAreaView } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { PRO_FEATURES } from '../services/subscription';

interface ProGateCardProps {
  icon: string;
  title: string;
  subtitle: string;
  highlights: string[];
  onUnlockPress: () => void;
  onBackToDashboard?: () => void;
}

export const ProGateCard: React.FC<ProGateCardProps> = ({
  icon,
  title,
  subtitle,
  highlights,
  onUnlockPress,
  onBackToDashboard
}) => {
  const { colors: themeColors, isDark } = useTheme();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: themeColors.bgDeep }]}>
      <ScrollView contentContainerStyle={styles.container}>
        <View
          style={[
            styles.heroCard,
            {
              backgroundColor: isDark ? '#0B1A3A' : '#FFFFFF',
              borderColor: isDark ? 'rgba(197, 161, 77, 0.45)' : '#CBD5E1'
            }
          ]}
        >
          <View style={styles.badgeRow}>
            <View style={styles.proPill}>
              <Text style={styles.proPillText}>👑 FONCTION BUDGÉO PRO</Text>
            </View>
          </View>

          <View style={styles.iconCircle}>
            <Text style={{ fontSize: 30 }}>{icon}</Text>
          </View>

          <Text style={[styles.title, { color: themeColors.textPrimary }]}>{title}</Text>
          <Text style={[styles.subtitle, { color: themeColors.textSecondary }]}>{subtitle}</Text>

          <View
            style={[
              styles.listBox,
              {
                backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                borderColor: themeColors.borderSubtle
              }
            ]}
          >
            <Text style={[styles.listTitle, { color: themeColors.accentAmber }]}>
              CE QUE VOUS DÉBLOQUEZ ICI
            </Text>
            {highlights.map((item, idx) => (
              <View key={idx} style={styles.listRow}>
                <Text style={styles.check}>✓</Text>
                <Text style={[styles.listText, { color: themeColors.textPrimary }]}>{item}</Text>
              </View>
            ))}
          </View>

          <View
            style={[
              styles.allProBox,
              {
                backgroundColor: isDark ? 'rgba(37, 80, 159, 0.16)' : '#EFF6FF',
                borderColor: isDark ? 'rgba(56, 189, 248, 0.25)' : '#BFDBFE'
              }
            ]}
          >
            <Text style={[styles.allProTitle, { color: themeColors.accentCyan }]}>
              INCLUS DANS CHAQUE PASS BUDGÉO PRO
            </Text>
            {PRO_FEATURES.map((f, idx) => (
              <Text key={idx} style={[styles.allProItem, { color: themeColors.textSecondary }]}>
                • {f}
              </Text>
            ))}
          </View>

          <TouchableOpacity
            style={styles.ctaBtn}
            onPress={onUnlockPress}
            activeOpacity={0.85}
          >
            <Text style={styles.ctaText}>👑 Découvrir les Pass Budgéo Pro</Text>
            <Text style={styles.ctaSub}>Dès 500 FCFA/mois • Sans reconduction forcée</Text>
          </TouchableOpacity>

          {onBackToDashboard ? (
            <TouchableOpacity style={styles.backBtn} onPress={onBackToDashboard}>
              <Text style={[styles.backText, { color: themeColors.textSecondary }]}>
                ← Continuer en Offre Gratuite (Découverte)
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { padding: 18, paddingBottom: 32 },
  heroCard: {
    borderRadius: 24,
    borderWidth: 1.5,
    padding: 20,
    alignItems: 'center'
  },
  badgeRow: {
    marginBottom: 14
  },
  proPill: {
    backgroundColor: 'rgba(197, 161, 77, 0.2)',
    borderWidth: 1,
    borderColor: '#C5A14D',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 99
  },
  proPillText: {
    color: '#C5A14D',
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 0.6
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: 'rgba(37, 80, 159, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12
  },
  title: {
    fontSize: 19,
    fontWeight: '900',
    textAlign: 'center',
    marginBottom: 6
  },
  subtitle: {
    fontSize: 12.5,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 16
  },
  listBox: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12
  },
  listTitle: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginBottom: 8
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 6
  },
  check: {
    color: '#10B981',
    fontSize: 13,
    fontWeight: '900'
  },
  listText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 17
  },
  allProBox: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 16
  },
  allProTitle: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 6
  },
  allProItem: {
    fontSize: 11.5,
    lineHeight: 17
  },
  ctaBtn: {
    width: '100%',
    backgroundColor: '#C5A14D',
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    shadowColor: '#C5A14D',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 5
  },
  ctaText: {
    color: '#072152',
    fontSize: 14.5,
    fontWeight: '900'
  },
  ctaSub: {
    color: '#1E293B',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2
  },
  backBtn: {
    marginTop: 14,
    paddingVertical: 6
  },
  backText: {
    fontSize: 12,
    fontWeight: '600'
  }
});
