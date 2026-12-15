/** Which screen is in front: sign-in, the codes, or the app itself. */
import { useEffect, useState, type ReactNode } from 'react'
import { ActivityIndicator, BackHandler, KeyboardAvoidingView, Pressable, StatusBar, StyleSheet, Text, useColorScheme, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { openConversation, resumeView } from '../../chat-front/src/chat/client'
import { totalUnread, useChat } from '../../chat-front/src/chat/store'
import { useLang } from '../../chat-front/src/chat/useChat'
import { start, touched, useApp } from '../app/lock'
import { startUpdates } from '../app/update'
import { useWords } from '../app/words'
import { Shell as Native } from '../native'
import { Call } from './Call'
import { Chats } from './Chats'
import { Conversation } from './Conversation'
import { Icon } from './icons'
import { Avatar, Button, C, confirm, Dialogs, dropDialogs, s, Unread } from './kit'
import { Manage } from './Manage'
import { MessagePopup } from './MessagePopup'
import { Me } from './Me'
import { Setup, Unlock } from './Pin'
import { SignIn } from './SignIn'
import { applyTheme } from './theme'
import { offerUpdate } from './updates'
import { Beneath, PageLayers, useFirstX, useLayers } from './pages'
import { SecureKeyboardHost } from './SecureKeyboard'

type Section = 'contacts' | 'me' | 'manage'

function Main() {
  const { a } = useLang()

  const section = useChat((st) => st.section)
  const activeConv = useChat((st) => st.activeConv)
  const unread = useChat(totalUnread)
  const me = useChat((st) => st.me?.userId)
  const canManage = useChat((st) => st.permissions.length > 0)
  const welcome = useChat((st) => st.welcome)

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (useChat.getState().activeConv) void openConversation(null)
      // Leaving the app locks it.
      else Native.background()
      return true
    })
    return () => back.remove()
  }, [])
  useEffect(() => resumeView(), [section])
  // Updates are looked for only while the app is open for use.
  useEffect(() => {
    const open = () => useApp.getState().screen === 'main' && !useApp.getState().covered
    return startUpdates(open, (version) => void offerUpdate(version))
  }, [])
  useEffect(() => {
    if (!welcome) return
    void confirm({ title: a.welcomeTitle, body: a.welcomeIme, yes: a.welcomeOk }).then(() => useChat.setState({ welcome: false }))
  }, [welcome])

  const tabs: [Section, string][] = [['contacts', a.tabContacts], ['me', a.tabMe], ...(canManage ? ([['manage', a.tabManagement]] as [Section, string][]) : [])]
  // The page of the tab in front: also what a chat shows beneath itself while it slides away.
  const sectionView = section === 'me' ? <Me /> : section === 'manage' && canManage ? <Manage /> : <Chats />
  return (
    <View style={s.screen}>
      <View style={{ flex: 1 }}>
        {activeConv ? <Conversation key={activeConv} conv={activeConv} under={sectionView} /> : sectionView}
      </View>
      <MessagePopup />
      {activeConv ? null : (
        <View style={{ flexDirection: 'row', backgroundColor: C.card, borderTopWidth: 1, borderColor: C.line }}>
          {tabs.map(([id, title]) => (
            <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: section === id }} onPress={() => useChat.setState({ section: id })} style={{ flex: 1, paddingVertical: 6, justifyContent: 'center', alignItems: 'center', gap: 2 }}>
              <View>
                {id === 'me' && me ? <Avatar userId={me} size={24} /> : <Icon name={id === 'contacts' ? 'messageCircle' : id === 'me' ? 'user' : 'shield'} size={24} color={section === id ? C.accent : C.dim} />}
                {id === 'contacts' && unread > 0 ? (
                  <View style={{ position: 'absolute', top: -6, left: 16 }}>
                    <Unread n={unread} />
                  </View>
                ) : null}
              </View>
              <Text style={{ fontSize: 12, color: section === id ? C.accent : C.dim }}>{title}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <SecureKeyboardHost />
    </View>
  )
}

function Front() {
  const screen = useApp((st) => st.screen)
  const covered = useApp((st) => st.covered)
  const w = useWords()
  const call = useChat((st) => st.call)
  const ready = useChat((st) => st.phase === 'ready')
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    void start()
  }, [])
  // Nothing opened over the chats may stay over a lock screen.
  useEffect(() => {
    if (screen !== 'main' || covered) dropDialogs()
    setAsking(false)
  }, [screen, covered])

  if (screen === 'loading') return <ActivityIndicator style={{ flex: 1 }} color={C.accent} />
  if (screen === 'password') return <SignIn />
  if (screen === 'unlock') return <Unlock />
  if (covered) {
    // A call goes on behind a locked app: only the call, until the code is entered.
    return asking ? (
      <Unlock over onCancel={() => setAsking(false)} />
    ) : (
      <View style={{ flex: 1 }}>
        {call ? <Call /> : null}
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: '#101418', alignItems: 'center', paddingTop: 4 }}>
          <Text style={{ color: '#8b949e' }}>{w.covered}</Text>
          <Button title={w.unlockToView} kind="plain" onPress={() => setAsking(true)} />
        </View>
      </View>
    )
  }
  return (
    <View style={{ flex: 1 }}>
      {screen === 'setup' && ready ? <Setup /> : screen === 'main' && ready ? <Main /> : <ActivityIndicator style={{ flex: 1 }} color={C.accent} />}
      {ready && call ? <Call small={screen === 'main'} /> : null}
    </View>
  )
}

/**
 * Keeps what is typed into above the keyboard. The avoiding view measures itself from the top of the safe area while the keyboard
 * is measured from the top of the screen, so the status bar's height has to be added, or the field ends up behind the keys.
 */
function AboveKeyboard({ children }: { children: ReactNode }) {
  const inset = useSafeAreaInsets()
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={inset.top}>
      {children}
    </KeyboardAvoidingView>
  )
}

export default function Root() {
  const dark = useColorScheme() === 'dark'
  const settings = useChat((st) => st.section !== 'contacts' && !st.activeConv)
  // Before anything below draws: all of it is drawn again when this changes, with nothing lost.
  applyTheme(dark, settings)
  // Pages over the screen are layers of this window; the screen beneath moves with the first of them.
  const firstX = useFirstX()
  const layered = useLayers((st) => st.list.length > 0)
  return (
    <SafeAreaProvider>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <SafeAreaView style={{ flex: 1, backgroundColor: C.card }}>
        {/* Every touch counts as use, for the idle lock. */}
        <View style={{ flex: 1, backgroundColor: C.bg }} onTouchStart={touched}>
          <Beneath x={firstX}>
            <AboveKeyboard>
              <Front />
            </AboveKeyboard>
          </Beneath>
          {layered ? (
            <View style={StyleSheet.absoluteFill}>
              <AboveKeyboard>
                <PageLayers />
              </AboveKeyboard>
            </View>
          ) : null}
          <Dialogs />
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  )
}
