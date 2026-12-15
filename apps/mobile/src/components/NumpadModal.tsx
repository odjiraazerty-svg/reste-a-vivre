import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { DynamicPocketDefinition, PocketConfig } from '@rav/engine';
import { TrackingMode } from '../services/storage';
import { useTheme } from '../theme/ThemeContext';
import { colors } from '../theme/colors';
import { useKeyboardInset } from '../hooks/useKeyboardInset';

interface NumpadModalProps {
  visible: boolean;
  onClose: () => void;
  onValidate: (pocketKey: any, amount: number, label?: string) => void;
  pockets?: (DynamicPocketDefinition | PocketConfig)[];
  currency?: string;
  initialPocket?: any;
  trackingMode?: TrackingMode;
  recentLabels?: string[];
}

const DEFAULT_FREE_SUGGESTIONS = ['Repas', 'Transport', 'Courses', 'Pour enfants', 'Pharmacie', 'Café', 'Téléphone'];

export const NumpadModal: React.FC<NumpadModalProps> = ({
  visible,
  onClose,
  onValidate,
  pockets,
  currency = '€',
  initialPocket = null,
  trackingMode = 'POCKETS',
  recentLabels = []
}) => {
  const { colors: themeColors, isDark } = useTheme();
  const { bottomOffset, cardBottomPadding, maxModalHeight } = useKeyboardInset();
  const [buffer, setBuffer] = useState('0');
  const [customLabel, setCustomLabel] = useState('');
  const [targetPocket, setTargetPocket] = useState<any>(null);

  useEffect(() => {
    setTargetPocket(initialPocket || null);
    if (visible) {
      setBuffer('0');
      setCustomLabel('');
    }
  }, [initialPocket, visible]);

  const defaultPockets = [
    { id: 'pocket_food', name: 'Repas', icon: '🥗', colorHex: colors.pocketFood },
    { id: 'pocket_transport', name: 'Transport', icon: '🚗', colorHex: colors.pocketTransport },
    { id: 'pocket_pleasure', name: 'Plaisirs', icon: '☕', colorHex: colors.pocketPleasure },
    { id: 'pocket_cushion', name: 'Coussin', icon: '🛡️', colorHex: colors.pocketCushion }
  ];

  const activePockets = (pockets && pockets.length > 0) ? pockets : defaultPockets;
  const isFreeMode = trackingMode === 'FREE' && !targetPocket;

  const quickChips = currency === 'FCFA'
    ? ['500', '1000', '2000', '5000']
    : ['2', '8.50', '15', '30'];

  const labelSuggestions = Array.from(
    new Set([...recentLabels.filter(Boolean), ...DEFAULT_FREE_SUGGESTIONS])
  ).slice(0, 10);

  const handleKeyPress = (char: string) => {
    try {
      Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
    } catch (e) {}

    if (buffer === '0' && char !== '.') {
      setBuffer(char);
    } else {
      if (char === '.' && buffer.includes('.')) return;
      if (buffer.length < 9) {
        setBuffer(buffer + char);
      }
    }
  };

  const handleBackspace = () => {
    try {
      Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
    } catch (e) {}

    if (buffer.length > 1) {
      setBuffer(buffer.slice(0, -1));
    } else {
      setBuffer('0');
    }
  };

  const handleQuickChip = (amount: string) => {
    try {
      Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
    } catch (e) {}
    setBuffer(amount);
  };

  const handlePocketSubmit = (pocket: any) => {
    const num = parseFloat(buffer);
    if (!isNaN(num) && num > 0) {
      try {
        Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
      } catch (e) {}
      const pKey = pocket.id || pocket.key;
      const finalLabel = customLabel.trim() || pocket.name || 'Dépense';
      onValidate(pKey, num, finalLabel);
      setBuffer('0');
      setCustomLabel('');
      onClose();
    }
  };

  const handleFreeSubmit = () => {
    const num = parseFloat(buffer);
    if (!isNaN(num) && num > 0) {
      try {
        Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
      } catch (e) {}
      const finalLabel = customLabel.trim() || 'Dépense libre';
      onValidate('FREE', num, finalLabel);
      setBuffer('0');
      setCustomLabel('');
      onClose();
    }
  };

  const numericAmount = parseFloat(buffer) || 0;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View
        style={[
          styles.overlay,
          {
            backgroundColor: isDark ? 'rgba(7, 9, 14, 0.94)' : 'rgba(15, 23, 42, 0.65)',
            paddingBottom: bottomOffset
          }
        ]}
      >
        <View
          style={[
            styles.modalContent,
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
            {/* En-tête */}
            <View style={styles.header}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: themeColors.textPrimary }]}>
                  {targetPocket
                    ? `💸 Dépense • ${targetPocket.icon} ${targetPocket.name}`
                    : isFreeMode
                      ? '💸 Nouvelle Dépense'
                      : '💸 Saisir une dépense'}
                </Text>
                {targetPocket ? (
                  <Text style={[styles.subtitleTarget, { color: themeColors.accentCyan }]}>
                    Poche sélectionnée au toucher
                  </Text>
                ) : isFreeMode ? (
                  <Text style={[styles.subtitleTarget, { color: themeColors.accentCyan }]}>
                    Déduite directement de votre budget du jour
                  </Text>
                ) : null}
              </View>
              <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                <Text style={[styles.closeText, { color: themeColors.textMuted }]}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Montant saisi en gros */}
            <View style={[styles.amountBox, { backgroundColor: isDark ? 'rgba(0, 0, 0, 0.3)' : '#F8FAFC', borderColor: themeColors.borderSubtle }]}>
              <Text style={[styles.amountVisual, { color: themeColors.textPrimary }]}>
                {buffer} <Text style={[styles.currVisual, { color: themeColors.accentCyan }]}>{currency}</Text>
              </Text>
              <Text style={[styles.hint, { color: themeColors.textMuted }]}>
                {isFreeMode
                  ? '1. Tapez le montant • 2. Indiquez le libellé • 3. Validez'
                  : targetPocket
                    ? 'Tapez le montant puis validez ci-dessous'
                    : '1. Tapez le montant • 2. Touchez une poche ci-dessous'}
              </Text>
            </View>

            {/* Champ Libellé (principal en mode Libre, optionnel en mode Poches) */}
            <View style={styles.labelSection}>
              <TextInput
                style={[
                  styles.labelInput,
                  {
                    backgroundColor: themeColors.bgInput,
                    borderColor: isFreeMode ? themeColors.accentCyan : themeColors.borderSubtle,
                    color: themeColors.textPrimary
                  }
                ]}
                value={customLabel}
                onChangeText={setCustomLabel}
                placeholder={
                  isFreeMode
                    ? 'Libellé : ex. Pharmacie, Taxi, Déjeuner, Coiffeur...'
                    : 'Libellé (optionnel) : ex. Boulangerie, Carburant...'
                }
                placeholderTextColor={themeColors.textMuted}
              />

              {isFreeMode ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.suggestionsScroll}>
                  {labelSuggestions.map(s => {
                    const active = customLabel.trim().toLowerCase() === s.toLowerCase();
                    return (
                      <TouchableOpacity
                        key={s}
                        style={[
                          styles.suggestionPill,
                          {
                            backgroundColor: active
                              ? themeColors.accentEmerald
                              : isDark
                                ? 'rgba(255,255,255,0.06)'
                                : '#EBF1FB',
                            borderColor: active ? themeColors.accentEmerald : themeColors.borderSubtle
                          }
                        ]}
                        onPress={() => setCustomLabel(s)}
                      >
                        <Text style={[styles.suggestionText, { color: active ? '#FFFFFF' : themeColors.textSecondary }]}>
                          {s}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              ) : null}
            </View>

            {/* Puces rapides de montant */}
            <View style={styles.chipsRow}>
              {quickChips.map((amt) => (
                <TouchableOpacity
                  key={amt}
                  style={[styles.chip, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : '#F1F5F9', borderColor: themeColors.borderSubtle }]}
                  onPress={() => handleQuickChip(amt)}
                >
                  <Text style={[styles.chipText, { color: themeColors.textPrimary }]}>{amt}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Pavé Numérique */}
            <View style={styles.numpad}>
              {[['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['.', '0', '⌫']].map((row, rIdx) => (
                <View key={rIdx} style={styles.numpadRow}>
                  {row.map((btn) => (
                    <TouchableOpacity
                      key={btn}
                      style={[styles.keyBtn, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC', borderColor: themeColors.borderSubtle }]}
                      onPress={() => (btn === '⌫' ? handleBackspace() : handleKeyPress(btn))}
                    >
                      <Text style={[styles.keyText, { color: themeColors.textPrimary }]}>{btn}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ))}
            </View>

            {/* Validation Mode Libre */}
            {isFreeMode ? (
              <TouchableOpacity
                style={[
                  styles.btnDirectValidate,
                  { backgroundColor: themeColors.accentEmerald },
                  numericAmount <= 0 && styles.btnDirectValidateDisabled
                ]}
                onPress={handleFreeSubmit}
                disabled={numericAmount <= 0}
                activeOpacity={0.85}
              >
                <Text style={styles.btnDirectValidateText}>
                  ✅ Enregistrer {numericAmount > 0 ? `${buffer} ${currency}` : 'la dépense'}
                  {customLabel.trim() ? ` • ${customLabel.trim()}` : ''}
                </Text>
              </TouchableOpacity>
            ) : (
              <>
                {/* Bouton de validation directe si poche pré-sélectionnée */}
                {targetPocket ? (
                  <TouchableOpacity
                    style={[
                      styles.btnDirectValidate,
                      { backgroundColor: targetPocket.colorHex || themeColors.accentEmerald },
                      numericAmount <= 0 && styles.btnDirectValidateDisabled
                    ]}
                    onPress={() => handlePocketSubmit(targetPocket)}
                    disabled={numericAmount <= 0}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.btnDirectValidateText}>
                      ✅ Valider dans {targetPocket.icon} {targetPocket.name}
                    </Text>
                  </TouchableOpacity>
                ) : null}

                {/* Poches Directes Dynamiques */}
                <Text style={[styles.secondTapTitle, { color: themeColors.textMuted }]}>
                  {targetPocket ? 'OU CHANGER DE POCHE :' : '👉 2ÈME TAP : VALIDER DIRECTEMENT DANS :'}
                </Text>
                <View style={styles.pocketValidationGrid}>
                  {activePockets.map((p) => {
                    const borderCol = p.colorHex || themeColors.accentEmerald;
                    const shortName = p.name.split('&')[0].trim();
                    const isSelected = targetPocket && (targetPocket.id === p.id || targetPocket.name === p.name);

                    return (
                      <TouchableOpacity
                        key={p.id || p.name}
                        style={[
                          styles.pocketBtn,
                          { borderColor: borderCol, backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC' },
                          isSelected && {
                            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#EBF1FB',
                            borderWidth: 2
                          }
                        ]}
                        onPress={() => handlePocketSubmit(p)}
                      >
                        <Text style={styles.pIcon}>{p.icon}</Text>
                        <Text
                          style={[
                            styles.pLabel,
                            { color: isSelected ? themeColors.textPrimary : themeColors.textSecondary },
                            isSelected && { fontWeight: '800' }
                          ]}
                          numberOfLines={1}
                        >
                          {shortName}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end'
  },
  modalContent: {
    paddingTop: 18,
    paddingHorizontal: 18,
    paddingBottom: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8
  },
  title: {
    fontSize: 16,
    fontWeight: '800'
  },
  subtitleTarget: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2
  },
  closeBtn: {
    padding: 6
  },
  closeText: {
    fontSize: 16,
    fontWeight: 'bold'
  },
  amountBox: {
    alignItems: 'center',
    marginVertical: 4,
    padding: 10,
    borderRadius: 16,
    borderWidth: 1
  },
  amountVisual: {
    fontSize: 30,
    fontWeight: '900'
  },
  currVisual: {
    fontSize: 17,
    fontWeight: '700'
  },
  hint: {
    fontSize: 10.5,
    marginTop: 3,
    textAlign: 'center'
  },
  labelSection: {
    marginVertical: 8
  },
  labelInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    fontWeight: '600'
  },
  suggestionsScroll: {
    marginTop: 7
  },
  suggestionPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
    marginRight: 6
  },
  suggestionText: {
    fontSize: 11,
    fontWeight: '700'
  },
  chipsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8
  },
  chip: {
    flex: 1,
    paddingVertical: 6,
    marginHorizontal: 3,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700'
  },
  numpad: {
    marginBottom: 8
  },
  numpadRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 5
  },
  keyBtn: {
    flex: 1,
    marginHorizontal: 4,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1
  },
  keyText: {
    fontSize: 17,
    fontWeight: '700'
  },
  btnDirectValidate: {
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
    marginBottom: 10
  },
  btnDirectValidateDisabled: {
    opacity: 0.45
  },
  btnDirectValidateText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800'
  },
  secondTapTitle: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 6
  },
  pocketValidationGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6
  },
  pocketBtn: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center'
  },
  pIcon: {
    fontSize: 18,
    marginBottom: 2
  },
  pLabel: {
    fontSize: 10,
    fontWeight: '700'
  },
  btnFreeFallback: {
    marginTop: 8,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center'
  },
  btnFreeFallbackText: {
    fontSize: 11.5,
    fontWeight: '700'
  }
});
