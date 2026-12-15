import type { StackCardStyleInterpolator, TransitionPreset } from 'expo-router/js-stack'

/**
 * The "vault" page transition: the new screen slides up on a spring while the screen under it scales to 0.94,
 * rounds its corners and fades out (cards are transparent over the shared space background, so the one below must
 * get out of the way rather than be dimmed). Used by the JS stack in app/_layout.tsx.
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
      opacity: under ? under.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: 'clamp' }) : 1,
      transform: [
        { translateY },
        { scale: under ? under.interpolate({ inputRange: [0, 1], outputRange: [1, 0.94], extrapolate: 'clamp' }) : 1 },
      ],
      borderRadius: under ? under.interpolate({ inputRange: [0, 1], outputRange: [0, 28], extrapolate: 'clamp' }) : 0,
      overflow: 'hidden',
    },
  }
}

/** Reduce motion: a plain cross-fade (the screen below fades out as the new one fades in). */
export const fadeInterpolator: StackCardStyleInterpolator = ({ current, next }) => ({
  cardStyle: {
    opacity: next
      ? next.progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0], extrapolate: 'clamp' })
      : current.progress,
  },
})

export const fadeSpec: TransitionPreset['transitionSpec'] = {
  open: { animation: 'timing', config: { duration: 200 } },
  close: { animation: 'timing', config: { duration: 200 } },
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
