import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { SubscriptionState } from '../services/subscription';
import { useTheme } from '../theme/ThemeContext';

interface RenewalBannerProps {
  subscription: SubscriptionState;
  dismissed?: boolean;
  onDismiss: () => void;
  onRenewPress: () => void;
}

/**
 * Bandeau de relance douce (J-3 avant expiration ou Pass expiré),
 * permettant un renouvellement en 2 clics sans reconduction forcée.
 */
export const RenewalBanner: React.FC<RenewalBannerProps> = ({
  subscription,
  dismissed = false,
  onDismiss,
  onRenewPress
}) => {
  const { isDark } = useTheme();

  if (dismissed) return null;
  if (!subscription.isExpiringSoon && !subscription.isExpired) return null;

  const isExpired = subscription.isExpired;
  const expiryDateStr = subscription.expiresAt
    ? new Date(subscription.expiresAt).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })
    : '';

  const daysText = subscription.daysRemaining <= 1
    ? "aujourd'hui ou demain"
    : `dans ${subscription.daysRemaining} jours`;

  return (
    <View
      style={[
        styles.banner,
        isExpired
          ? {
              backgroundColor: isDark ? 'rgba(244, 63, 94, 0.16)' : '#FFF1F2',
              borderBottomColor: isDark ? 'rgba(244, 63, 94, 0.35)' : '#FECDD3'
            }
          : {
              backgroundColor: isDark ? 'rgba(197, 161, 77, 0.18)' : '#FEF9E7',
              borderBottomColor: isDark ? 'rgba(197, 161, 77, 0.45)' : '#FDE68A'
            }
      ]}
    >
      <View style={styles.left}>
        <Text style={styles.icon}>{isExpired ? '🔔' : '⏳'}</Text>
        <View style={{ flex: 1 }}>
          <Text
            style={[
              styles.title,
              { color: isExpired ? (isDark ? '#FDA4AF' : '#BE123C') : (isDark ? '#FDE68A' : '#92400E') }
            ]}
            numberOfLines={2}
          >
            {isExpired
              ? 'Votre Pass Budgéo Pro a expiré — vos données restent intactes.'
              : `Votre Pass Budgéo Pro expire ${daysText}${expiryDateStr ? ` (${expiryDateStr})` : ''}.`}
          </Text>
          <Text style={[styles.sub, { color: isDark ? '#CBD5E1' : '#64748B' }]}>
            Sans reconduction forcée • Renouvelez en 2 clics
          </Text>
        </View>
      </View>

      <View style={styles.right}>
        <TouchableOpacity
          style={[
            styles.renewBtn,
            { backgroundColor: isExpired ? '#E11D48' : '#C5A14D' }
          ]}
          onPress={onRenewPress}
          activeOpacity={0.85}
        >
          <Text style={[styles.renewBtnText, { color: isExpired ? '#FFFFFF' : '#072152' }]}>
            {isExpired ? 'Réactiver' : 'Renouveler'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onDismiss} style={styles.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontWeight: '800', fontSize: 12 }}>✕</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 8
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1
  },
  icon: {
    fontSize: 16
  },
  title: {
    fontSize: 11.5,
    fontWeight: '800',
    lineHeight: 15
  },
  sub: {
    fontSize: 10,
    fontWeight: '600',
    marginTop: 1
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  renewBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9
  },
  renewBtnText: {
    fontSize: 11,
    fontWeight: '800'
  },
  closeBtn: {
    padding: 3
  }
});
