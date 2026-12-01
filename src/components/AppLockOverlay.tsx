import React, { useEffect } from 'react';
import {
  Alert,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Lock, ScanFace } from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import { useAppLock } from '@/hooks/useAppLock';
import { ClayButton } from '@/components/ui';

/**
 * Camada de bloqueio sobre o roteador. Usa Modal para cobrir também as telas
 * apresentadas nativamente (formSheet no iOS). O roteador continua montado por
 * baixo, então a navegação não se perde ao desbloquear.
 */
export function AppLockOverlay() {
  const theme = useAppTheme();
  const { isCovered, isLocked, state, unlock, dismissNotice } = useAppLock();
  const notice = state.notice;

  // Aviso quando o bloqueio é desligado por falta de senha no aparelho.
  useEffect(() => {
    if (!notice || state.phase !== 'unlocked') return;
    Alert.alert('Bloqueio desligado', notice, [
      { text: 'Entendi', onPress: dismissNotice },
    ]);
  }, [notice, state.phase, dismissNotice]);

  if (!isCovered) return null;

  const loading = state.phase === 'loading';
  const showButton = isLocked && !loading;

  return (
    <Modal
      visible
      transparent={false}
      animationType="none"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      onRequestClose={() => {}}
      supportedOrientations={['portrait', 'portrait-upside-down', 'landscape']}
    >
      <View
        style={[styles.fill, { backgroundColor: theme.colors.background }]}
        accessibilityViewIsModal
      >
        <ScrollView
          contentContainerStyle={styles.content}
          bounces={false}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.inner}>
            <Image
              source={require('../../assets/images/logo.png')}
              style={styles.logo}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <View
              style={[
                styles.lockCircle,
                { backgroundColor: theme.colors.primaryLight },
              ]}
            >
              <Lock size={26} color={theme.colors.primary} />
            </View>
            <Text
              accessibilityRole="header"
              style={[
                theme.typography.h1,
                styles.title,
                { color: theme.colors.textPrimary },
              ]}
            >
              Guardô bloqueado
            </Text>
            {showButton ? (
              <>
                <Text
                  style={[
                    theme.typography.body,
                    styles.hint,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  Use o Face ID ou a senha do aparelho para ver seus dados.
                </Text>
                <ClayButton
                  title="Desbloquear"
                  size="lg"
                  onPress={unlock}
                  disabled={state.authenticating}
                  icon={<ScanFace size={20} color="#FFFFFF" />}
                  style={styles.button}
                />
              </>
            ) : null}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    paddingTop: Platform.OS === 'android' ? 24 : 0,
  },
  content: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  inner: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
  },
  logo: {
    width: 120,
    height: 120,
    resizeMode: 'contain',
    marginBottom: 16,
  },
  lockCircle: {
    width: 56,
    height: 56,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    textAlign: 'center',
    marginBottom: 8,
  },
  hint: {
    textAlign: 'center',
    marginBottom: 20,
  },
  button: {
    alignSelf: 'stretch',
  },
});
