import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Linking, Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../theme/ThemeContext';

const SUPPORT_PHONE_DISPLAY = '+225 01 42 95 84 96';
const SUPPORT_PHONE_TEL = '+2250142958496';
const SUPPORT_WHATSAPP_DIGITS = '2250142958496';

interface SupportContactBarProps {
  title?: string;
  whatsappMessage?: string;
  compact?: boolean;
  style?: any;
}

/**
 * Barre d'assistance discrète et esthétique (Appel & WhatsApp)
 * adaptée aux thèmes Mode Nuit et Fond Blanc.
 */
export const SupportContactBar: React.FC<SupportContactBarProps> = ({
  title = 'Besoin d’aide ?',
  whatsappMessage = 'Bonjour Budgéo, j’ai besoin d’assistance.',
  compact = true,
  style
}) => {
  const { colors: themeColors, isDark } = useTheme();

  const openWhatsApp = () => {
    try {
      Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
    } catch {}
    const url = `https://wa.me/${SUPPORT_WHATSAPP_DIGITS}?text=${encodeURIComponent(whatsappMessage)}`;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    Linking.openURL(url).catch(() => {});
  };

  const openCall = () => {
    try {
      Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
    } catch {}
    Linking.openURL(`tel:${SUPPORT_PHONE_TEL}`).catch(() => {});
  };

  return (
    <View
      style={[
        styles.container,
        compact ? styles.containerCompact : styles.containerCard,
        {
          backgroundColor: isDark ? 'rgba(255, 255, 255, 0.035)' : '#F8FAFD',
          borderColor: isDark ? 'rgba(197, 161, 77, 0.25)' : '#D1DEF2'
        },
        style
      ]}
    >
      <View style={styles.left}>
        <Text style={[styles.title, { color: themeColors.textSecondary }]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[styles.phone, { color: themeColors.textPrimary }]} numberOfLines={1}>
          {SUPPORT_PHONE_DISPLAY}
        </Text>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity
          style={[
            styles.btn,
            {
              backgroundColor: isDark ? 'rgba(16, 185, 129, 0.16)' : '#ECFDF5',
              borderColor: isDark ? 'rgba(16, 185, 129, 0.4)' : '#A7F3D0'
            }
          ]}
          onPress={openWhatsApp}
          activeOpacity={0.8}
        >
          <Text style={[styles.btnText, { color: isDark ? '#34D399' : '#047857' }]}>
            💬 WhatsApp
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.btn,
            {
              backgroundColor: isDark ? 'rgba(37, 80, 159, 0.25)' : '#EFF6FF',
              borderColor: isDark ? 'rgba(56, 189, 248, 0.35)' : '#BFDBFE'
            }
          ]}
          onPress={openCall}
          activeOpacity={0.8}
        >
          <Text style={[styles.btnText, { color: isDark ? '#7DD3FC' : '#1D4ED8' }]}>
            {compact ? '📞' : '📞 Appeler'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    gap: 8
  },
  containerCompact: {
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 11
  },
  containerCard: {
    borderRadius: 16,
    paddingVertical: 11,
    paddingHorizontal: 13
  },
  left: {
    flex: 1,
    minWidth: 0
  },
  title: {
    fontSize: 10.5,
    fontWeight: '700'
  },
  phone: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 1,
    letterSpacing: 0.2
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  btn: {
    borderWidth: 1,
    borderRadius: 99,
    paddingVertical: 5.5,
    paddingHorizontal: 9
  },
  btnText: {
    fontSize: 11,
    fontWeight: '800'
  }
});
