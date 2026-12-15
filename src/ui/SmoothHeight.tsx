/**
 * Holds content whose height changes (a line that comes and goes, a keyboard that rises) and lets the height glide to the new value
 * instead of jumping. React Native's own layout animations are off on Android, so the height is measured and animated here.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, Easing, View, type StyleProp, type ViewStyle } from 'react-native'

export function SmoothHeight({ children, ms = 500, open = true, fromZero = false, to, onClosed, innerStyle }: {
  children?: ReactNode
  /** The height when open, when it is known beforehand: nothing is measured then, and the glide starts at once. */
  to?: number
  /** How long a growth takes (a shrinking takes half of it). */
  ms?: number
  /** False: the height goes to nothing. */
  open?: boolean
  /** The first height is reached from nothing too, not at once. */
  fromZero?: boolean
  /** The height has gone to nothing. */
  onClosed?: () => void
  innerStyle?: StyleProp<ViewStyle>
}) {
  const height = useRef(new Animated.Value(0)).current
  const natural = useRef<number | null>(null)
  const running = useRef<Animated.CompositeAnimation | null>(null)
  // Where the height is going (or is): asked for again, it must not start over, or a glide that is asked for again and again crawls.
  const target = useRef<number | null>(null)
  // Only while the height moves (or is nothing) is what does not fit cut off: at rest, what hangs out (a key's preview above the keyboard) shows.
  const [settled, setSettled] = useState(false)
  const live = useRef({ open, onClosed, ms })
  live.current = { open, onClosed, ms }

  const go = (to: number) => {
    const was = target.current
    if (was === to) return
    target.current = to
    // What has gone leaves an empty space until the height has caught up: that part is quicker, and starts fast.
    const shrinking = was !== null && to < was
    setSettled(false)
    running.current?.stop()
    const run = Animated.timing(height, {
      toValue: to,
      duration: shrinking ? Math.round(live.current.ms / 2) : live.current.ms,
      easing: shrinking ? Easing.out(Easing.cubic) : Easing.inOut(Easing.cubic),
      useNativeDriver: false,
    })
    running.current = run
    run.start(({ finished }) => {
      if (!finished) return
      setSettled(true)
      if (to === 0) live.current.onClosed?.()
    })
  }
  const measured = (h: number) => {
    const first = natural.current === null
    natural.current = h
    if (!live.current.open) return
    if (first && !fromZero) {
      target.current = h
      height.setValue(h)
      setSettled(true)
    } else go(h)
  }
  useEffect(() => {
    if (to !== undefined) go(open ? to : 0)
    else if (natural.current !== null) go(open ? natural.current : 0)
  }, [open, to])
  useEffect(() => () => running.current?.stop(), [])

  return (
    <Animated.View style={{ height, overflow: settled && target.current !== 0 ? 'visible' : 'hidden' }}>
      <View style={[{ position: 'absolute', left: 0, right: 0, top: 0 }, innerStyle]} onLayout={to === undefined ? (e) => measured(e.nativeEvent.layout.height) : undefined}>
        {children}
      </View>
    </Animated.View>
  )
}
