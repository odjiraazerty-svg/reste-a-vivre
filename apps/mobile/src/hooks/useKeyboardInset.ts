import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, Dimensions } from 'react-native';

/**
 * Gère proprement la hauteur du clavier logiciel et la barre tactile système Android (◀ ● ■)
 * à l'intérieur des Modals transparents (Android edge-to-edge, iOS et Web).
 * Détecte automatiquement si Android a déjà redimensionné la fenêtre (adjustResize) afin
 * d'éviter tout double décalage tout en garantissant que le formulaire reste 100% visible
 * au-dessus du clavier.
 */
export function useKeyboardInset() {
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [windowHeight, setWindowHeight] = useState(() => Dimensions.get('window').height);
  const baseWindowHeightRef = useRef(Dimensions.get('window').height);

  useEffect(() => {
    const dimSub = Dimensions.addEventListener('change', ({ window }) => {
      setWindowHeight(window.height);
      // Si la fenêtre grandit (clavier fermé ou rotation), mettre à jour la hauteur de référence
      if (window.height > baseWindowHeightRef.current) {
        baseWindowHeightRef.current = window.height;
      }
    });

    if (Platform.OS === 'web') {
      return () => {
        dimSub.remove();
      };
    }

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      const h = e?.endCoordinates?.height || 0;
      setKeyboardHeight(h);
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
      baseWindowHeightRef.current = Dimensions.get('window').height;
    });

    return () => {
      dimSub.remove();
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Sur Android moderne (edge-to-edge), la barre tactile système (◀ ● ■) mesure ~48dp
  const navBarInset = Platform.OS === 'android' ? 58 : Platform.OS === 'ios' ? 30 : 20;

  // Vérifier si Android a déjà réduit la hauteur de la fenêtre lors de l'ouverture du clavier
  const windowShrunkBy = Math.max(0, baseWindowHeightRef.current - windowHeight);
  const osAlreadyResized =
    Platform.OS === 'android' && keyboardHeight > 0 && windowShrunkBy >= keyboardHeight * 0.5;

  const bottomOffset = keyboardHeight > 0
    ? (osAlreadyResized ? 10 : keyboardHeight + 12)
    : 0;

  const cardBottomPadding = keyboardHeight > 0 ? 16 : navBarInset;
  const maxModalHeight = Math.max(
    260,
    windowHeight - bottomOffset - (Platform.OS === 'android' ? 64 : 84)
  );

  return {
    keyboardHeight,
    isKeyboardVisible: keyboardHeight > 0,
    bottomOffset,
    cardBottomPadding,
    navBarInset,
    maxModalHeight
  };
}
