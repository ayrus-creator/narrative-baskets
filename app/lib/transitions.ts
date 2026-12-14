import type { StackCardStyleInterpolator, TransitionPreset } from 'expo-router/js-stack'

/**
 * The "vault" page transition: the new screen slides up on a spring while the screen under it scales to 0.94,
 * rounds its corners and dims (the top card's overlay). Used by the JS stack in app/_layout.tsx.
 */
export const vaultInterpolator: StackCardStyleInterpolator = ({ current, next, layouts }) => {
  const translateY = current.progress.interpolate({
    inputRange: [0, 1],
    outputRange: [layouts.screen.height, 0],
    extrapolate: 'clamp',
  })
  const under = next?.progress
  return {
    cardStyle: {
      transform: [
        { translateY },
        { scale: under ? under.interpolate({ inputRange: [0, 1], outputRange: [1, 0.94], extrapolate: 'clamp' }) : 1 },
      ],
      borderRadius: under ? under.interpolate({ inputRange: [0, 1], outputRange: [0, 28], extrapolate: 'clamp' }) : 0,
      overflow: 'hidden',
    },
    overlayStyle: {
      backgroundColor: '#000',
      opacity: current.progress.interpolate({ inputRange: [0, 1], outputRange: [0, 0.6], extrapolate: 'clamp' }),
    },
  }
}

/** Physical: a slightly underdamped spring in, a firmer one out. */
export const vaultSpec: TransitionPreset['transitionSpec'] = {
  open: {
    animation: 'spring',
    config: {
      stiffness: 210,
      damping: 25,
      mass: 1,
      overshootClamping: false,
      restDisplacementThreshold: 0.5,
      restSpeedThreshold: 0.5,
    },
  },
  close: {
    animation: 'spring',
    config: {
      stiffness: 320,
      damping: 34,
      mass: 1,
      overshootClamping: true,
      restDisplacementThreshold: 0.5,
      restSpeedThreshold: 0.5,
    },
  },
}
