/** The call folded into a small window: who and for how long. It can be dragged about and rests against a side; a tap opens it. */
import { useRef } from 'react'
import { Animated, PanResponder, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { Avatar } from './kit'

const WIDTH = 76
const HEIGHT = 88
const EDGE = 8
const TOP = 64

/** Where it was left, kept for the next time. */
let rest: { left: boolean; y: number } = { left: false, y: 90 }

export function FloatingCall({ userId, time, label, onOpen }: { userId: string; time: string; label: string; onOpen: () => void }) {
  const { width, height } = useWindowDimensions()
  const xOf = (left: boolean) => (left ? EDGE : width - WIDTH - EDGE)
  const at = useRef(new Animated.ValueXY({ x: xOf(rest.left), y: rest.y })).current
  const open = useRef(onOpen)
  open.current = onOpen
  const bottom = height - HEIGHT - 120

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => at.extractOffset(),
      onPanResponderMove: Animated.event([null, { dx: at.x, dy: at.y }], { useNativeDriver: false }),
      onPanResponderRelease: (_e, g) => {
        at.flattenOffset()
        if (Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8) return open.current()
        const left = xOf(rest.left) + g.dx + WIDTH / 2 < width / 2
        rest = { left, y: Math.min(bottom, Math.max(TOP, rest.y + g.dy)) }
        Animated.spring(at, { toValue: { x: xOf(left), y: rest.y }, useNativeDriver: false }).start()
      },
      onPanResponderTerminate: () => at.flattenOffset(),
    }),
  ).current

  return (
    <Animated.View {...pan.panHandlers} accessible accessibilityRole="button" accessibilityLabel={label} style={[styles.window, at.getLayout()]}>
      <Avatar userId={userId} size={60} />
      <View style={styles.time}>
        <Text style={styles.timeText}>{time}</Text>
      </View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  window: {
    position: 'absolute',
    width: WIDTH,
    height: HEIGHT,
    borderRadius: 16,
    backgroundColor: '#1f6f43',
    alignItems: 'center',
    paddingTop: 8,
    elevation: 8,
  },
  // Over the foot of the picture.
  time: { marginTop: -10, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1 },
  timeText: { color: '#fff', fontSize: 12, fontVariant: ['tabular-nums'] },
})
