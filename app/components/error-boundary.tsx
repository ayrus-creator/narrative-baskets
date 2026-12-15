import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { fonts, palette } from '@/components/theme'

/**
 * Catches a crash anywhere below it and shows a friendly retry instead of a blank screen. "Try again" remounts
 * everything below (fresh state); the error is logged for the developer console.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null; attempt: number }> {
  state = { error: null as Error | null, attempt: 0 }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[orbit] screen crashed', error, info.componentStack)
  }

  retry = () => this.setState((s) => ({ error: null, attempt: s.attempt + 1 }))

  render() {
    if (this.state.error) {
      return (
        <View
          testID="error-boundary"
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 14 }}
        >
          <Text style={{ color: palette.text, fontFamily: fonts.display, fontSize: 22, textAlign: 'center' }}>
            Something slipped out of orbit
          </Text>
          <Text style={{ color: palette.text2, fontFamily: fonts.body, fontSize: 15, textAlign: 'center' }}>
            This screen hit a problem. Your money and orbits are safe.
          </Text>
          <Pressable
            onPress={this.retry}
            accessibilityRole="button"
            style={{
              backgroundColor: palette.crimson,
              borderRadius: 14,
              paddingHorizontal: 22,
              paddingVertical: 12,
              minHeight: 44,
            }}
          >
            <Text style={{ color: '#FFFFFF', fontFamily: fonts.bodySemi, fontSize: 16 }}>Try again</Text>
          </Pressable>
        </View>
      )
    }
    return (
      <View key={this.state.attempt} style={{ flex: 1 }}>
        {this.props.children}
      </View>
    )
  }
}
