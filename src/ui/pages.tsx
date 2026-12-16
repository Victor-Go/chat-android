/**
 * How the pages of the app come and go, all of them the same way (as on iOS). A page slides in from the right, and goes the same way:
 * by a swipe from the left edge (from any height), by the back button of its header, or by the phone's back button. While it moves
 * the page beneath moves too, from a third of the way out to its place, and darkens, and the page that moves has a shadow on its edge.
 * Pages that open over the screen are layers of the app's own window (not windows of their own), so that what is beneath can move.
 */
import { createContext, useLayoutEffect, useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, BackHandler, Easing, PanResponder, StyleSheet, View, useWindowDimensions } from 'react-native'
import { create } from 'zustand'
import { KeyboardScope, SecureKeyboardHost } from './SecureKeyboard'

/** What a page can be told: to go back the way the swipe does, and whether a function is the one that takes it back. */
export type PageControl = { dismiss: () => void; owns: (fn: () => void) => boolean }
export const PageContext = createContext<PageControl | null>(null)

/** A swipe that starts this close to the left edge of the screen takes the page back. */
const EDGE = 40
/** The page beneath starts this far (of the width) to the left. */
const PARALLAX = 0.3

/** The position of a page that is not on screen: nothing beneath it moves. */
const IDLE = new Animated.Value(100000)

/** A page with another one on top of it: it moves to meet it, and darkens. `x` is the place of the page above (0: covering). */
export function Beneath({ x = IDLE, children }: { x?: Animated.Value; children: ReactNode }) {
  const { width } = useWindowDimensions()
  const range = { inputRange: [0, width], extrapolate: 'clamp' as const }
  return (
    <Animated.View style={{ flex: 1, transform: [{ translateX: x.interpolate({ ...range, outputRange: [-width * PARALLAX, 0] }) }] }}>
      {children}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: x.interpolate({ ...range, outputRange: [0.14, 0] }) }]} />
    </Animated.View>
  )
}

/** The shadow a page throws on the one beneath it: a few strips, darker towards the page. */
function EdgeShadow() {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: -12, width: 12, flexDirection: 'row' }}>
      {[0.01, 0.02, 0.035, 0.05, 0.075, 0.11].map((a) => (
        <View key={a} style={{ width: 2, backgroundColor: `rgba(0,0,0,${a})` }} />
      ))}
    </View>
  )
}

export function SwipeBack({ onBack, under, enter = true, instant, controller, x: shared, children }: {
  onBack?: () => void
  /** The page this one was opened from, when it is not a layer of its own: drawn beneath while the page moves. */
  under?: ReactNode
  /** The page slides in as it appears. */
  enter?: boolean
  /** Going back is not a page leaving (a mode ends): no slide. */
  instant?: boolean
  controller?: { current: PageControl | null }
  /** Where the page is, when something else needs it (the layers beneath). */
  x?: Animated.Value
  children: ReactNode
}) {
  const { width } = useWindowDimensions()
  const own = useRef(new Animated.Value(enter ? width : 0)).current
  const x = shared ?? own
  // The page beneath is drawn only while the page moves: otherwise nobody sees it.
  const [moving, setMoving] = useState(enter)
  const wide = useRef(width)
  wide.current = width
  const back = useRef(onBack)
  back.current = onBack
  const quick = useRef(instant)
  quick.current = instant
  // `x` can outlive the page (a level's value): once the page is gone it is no longer this page's to move.
  const mounted = useRef(true)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useLayoutEffect(() => {
    if (!enter) return
    x.setValue(wide.current)
    setMoving(true)
    Animated.timing(x, { toValue: 0, duration: 250, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => setMoving(false))
  }, [])

  const dismiss = () => {
    const go = back.current
    if (!go) return
    if (quick.current) return void go()
    setMoving(true)
    // On to the edge of the screen, and only then away: it does not jump back for a moment.
    Animated.timing(x, { toValue: wide.current, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => {
      if (!mounted.current) return
      go()
      // The page is gone by now. If it is not (what it did was not to leave), it comes back.
      setTimeout(() => {
        if (!mounted.current) return
        x.setValue(0)
        setMoving(false)
      }, 300)
    })
  }
  const dismissRef = useRef(dismiss)
  dismissRef.current = dismiss
  const control = useRef<PageControl>({ dismiss: () => dismissRef.current(), owns: (fn) => fn === back.current }).current
  if (controller) controller.current = control

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (e, g) => !!back.current && e.nativeEvent.pageX - g.dx < EDGE && g.dx > 12 && Math.abs(g.dy) < g.dx,
      onPanResponderGrant: () => setMoving(true),
      onPanResponderMove: (_e, g) => x.setValue(Math.max(0, g.dx)),
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: (_e, g) => {
        if (g.dx > 90 || (g.dx > 40 && g.vx > 0.6)) {
          if (quick.current) {
            x.setValue(0)
            setMoving(false)
            back.current?.()
          } else dismissRef.current()
        } else Animated.spring(x, { toValue: 0, useNativeDriver: true }).start(() => setMoving(false))
      },
      onPanResponderTerminate: () => {
        x.setValue(0)
        setMoving(false)
      },
    }),
  ).current
  return (
    <PageContext.Provider value={onBack ? control : null}>
      <View style={{ flex: 1 }}>
        {moving && under ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Beneath x={x}>{under}</Beneath>
          </View>
        ) : null}
        <Animated.View {...pan.panHandlers} style={{ flex: 1, transform: [{ translateX: x }] }}>
          {children}
          <EdgeShadow />
        </Animated.View>
      </View>
    </PageContext.Provider>
  )
}

// ---- Pages that open over the screen: layers of the app's window

type Layer = { id: string; node: ReactNode; x: Animated.Value; control: { current: PageControl | null } }
export const useLayers = create<{ list: Layer[] }>(() => ({ list: [] }))

/**
 * Where the page at each level over the screen is: what is beneath moves with it. Always the same value for a level: a view keeps
 * what a native animation last did to it, so a value that went away with its page (the app locks) would leave the view pushed aside.
 */
const levels: Animated.Value[] = []
const levelX = (i: number): Animated.Value => (levels[i] ??= new Animated.Value(100000))
export const useFirstX = (): Animated.Value => levelX(0)

/** A page over the screen. It draws nothing where it is written: its content is shown by `PageLayers`, above everything else. */
export function PageOverlay({ children, color, onClose }: { children: ReactNode; color: string; onClose: () => void }) {
  const id = useRef(Math.random().toString(36).slice(2)).current
  const scope = useRef(Math.random().toString(36).slice(2)).current
  const x = useRef<Animated.Value | null>(null)
  x.current ??= levelX(useLayers.getState().list.length)
  const at = x.current
  const control = useRef<PageControl | null>(null)
  const node = (
    <KeyboardScope.Provider value={scope}>
      <SwipeBack x={at} controller={control} onBack={onClose}>
        <View style={{ flex: 1, backgroundColor: color }}>{children}</View>
        <SecureKeyboardHost />
      </SwipeBack>
    </KeyboardScope.Provider>
  )
  // Every time what is in the page changes, the layer is given the new content.
  useLayoutEffect(() => {
    useLayers.setState((s) => ({
      list: s.list.some((l) => l.id === id) ? s.list.map((l) => (l.id === id ? { ...l, node } : l)) : [...s.list, { id, node, x: at, control }],
    }))
  })
  useLayoutEffect(
    () => () => {
      // A page can be taken away without leaving (the app locks): what is beneath is put back where it belongs first, or it
      // would stay pushed aside and darkened.
      at.setValue(100000)
      useLayers.setState((s) => ({ list: s.list.filter((l) => l.id !== id) }))
    },
    [],
  )
  return null
}

/** Draws the pages that are over the screen, each beneath the next, and takes the phone's back button for the one on top. */
export function PageLayers() {
  const list = useLayers((s) => s.list)
  const latest = useRef(list)
  latest.current = list
  const any = list.length > 0
  useEffect(() => {
    if (!any) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      latest.current[latest.current.length - 1]?.control.current?.dismiss()
      return true
    })
    return () => back.remove()
  }, [any])
  return (
    <View style={{ flex: 1 }} pointerEvents="box-none">
      {list.map((l, i) => (
        <View key={l.id} style={StyleSheet.absoluteFill}>
          <Beneath x={list[i + 1]?.x ?? levelX(i + 1)}>{l.node}</Beneath>
        </View>
      ))}
    </View>
  )
}
