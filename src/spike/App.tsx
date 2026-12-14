import { useEffect, useRef, useState } from 'react'
import { DeviceEventEmitter, NativeModules, PermissionsAndroid, Platform, Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { mediaDevices, RTCIceCandidate, RTCPeerConnection } from 'react-native-webrtc'
import { createChunker, decodeAdpcm, fromBase64, toBase64 } from '../../chat-front/src/chat/net/relayAudio'
import { runSelfTest } from './selfTest'

const audio = NativeModules.ChatAudio as {
  startCall(): void
  endCall(): void
  refresh(): void
  setRoute(route: string): void
  startCapture(): void
  play(data: string): void
  stopRelay(): void
}

interface AudioState {
  inCall: boolean
  route: string
  available: string[]
  proximity: boolean
}

async function allow(): Promise<boolean> {
  const wanted: import('react-native').Permission[] = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO]
  if (Number(Platform.Version) >= 31) wanted.push(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT)
  if (Number(Platform.Version) >= 33) wanted.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)
  const got = await PermissionsAndroid.requestMultiple(wanted)
  return got[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] === 'granted'
}

/** A call with oneself over WebRTC: the direct path. You hear your own voice. */
async function directLoop(onState: (state: string) => void): Promise<() => void> {
  const mic = await mediaDevices.getUserMedia({ audio: true, video: false })
  const a = new RTCPeerConnection({ iceServers: [] })
  const b = new RTCPeerConnection({ iceServers: [] })
  const link = (from: RTCPeerConnection, to: RTCPeerConnection) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (from as any).addEventListener('icecandidate', (e: { candidate: RTCIceCandidate | null }) => e.candidate && void to.addIceCandidate(e.candidate))
  link(a, b)
  link(b, a)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(b as any).addEventListener('connectionstatechange', () => onState(b.connectionState))
  for (const track of mic.getTracks()) a.addTrack(track, mic)
  const offer = await a.createOffer({})
  await a.setLocalDescription(offer)
  await b.setRemoteDescription(offer)
  const answer = await b.createAnswer()
  await b.setLocalDescription(answer)
  await a.setRemoteDescription(answer)
  return () => {
    a.close()
    b.close()
    for (const track of mic.getTracks()) track.stop()
  }
}

/** The relayed path without the server: capture, the web code's chunking and codec, and playback a second later. */
function relayLoop(onPiece: () => void): () => void {
  const chunker = createChunker(16_000, (data) => {
    const pcm = decodeAdpcm(fromBase64(data))
    onPiece()
    setTimeout(() => audio.play(toBase64(new Uint8Array(pcm.buffer))), 1000)
  })
  const sub = DeviceEventEmitter.addListener('chatAudioCapture', (data: string) => {
    const bytes = fromBase64(data)
    const samples = new Int16Array(bytes.buffer, 0, bytes.length >> 1)
    chunker.push(Float32Array.from(samples, (v) => v / 32768))
  })
  chunker.force()
  audio.startCapture()
  return () => {
    sub.remove()
    audio.stopRelay()
  }
}

function Button({ title, onPress, on }: { title: string; onPress: () => void; on?: boolean }) {
  return (
    <Pressable onPress={onPress} style={{ padding: 14, margin: 4, borderRadius: 8, backgroundColor: on ? '#0a7' : '#345' }}>
      <Text style={{ color: '#fff', fontSize: 16 }}>{title}</Text>
    </Pressable>
  )
}

const ROUTES: [string, string][] = [['earpiece', '听筒'], ['speaker', '扬声器'], ['bluetooth', '蓝牙'], ['wired', '有线耳机']]

export default function App() {
  const [lines, setLines] = useState<string[]>([])
  const [state, setState] = useState<AudioState>({ inCall: false, route: 'earpiece', available: [], proximity: false })
  const [path, setPath] = useState<'' | 'direct' | 'relay'>('')
  const [pieces, setPieces] = useState(0)
  const stop = useRef<() => void>(() => {})

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('chatAudioState', setState)
    audio.refresh()
    void runSelfTest((line) => setLines((l) => [...l, line]))
    return () => sub.remove()
  }, [])

  const hangUp = () => {
    stop.current()
    stop.current = () => {}
    audio.endCall()
    setPath('')
  }

  const start = async (kind: 'direct' | 'relay') => {
    hangUp()
    if (!(await allow())) return setLines((l) => [...l, '没有麦克风权限'])
    audio.startCall()
    setPieces(0)
    setPath(kind)
    try {
      stop.current = kind === 'direct' ? await directLoop((c) => setLines((l) => [...l, `直连状态：${c}`])) : relayLoop(() => setPieces((n) => n + 1))
    } catch (e) {
      setLines((l) => [...l, `通话失败：${String(e)}`])
    }
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#111' }}>
        <ScrollView contentContainerStyle={{ padding: 12 }}>
          <Text style={{ color: '#fff', fontSize: 20 }}>验证版</Text>
          {lines.map((line, i) => (
            <Text key={i} style={{ color: line.startsWith('FAIL') ? '#f66' : '#ccc' }}>{line}</Text>
          ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 12 }}>
            <Button title="直连回环" on={path === 'direct'} onPress={() => void start('direct')} />
            <Button title="中转回环" on={path === 'relay'} onPress={() => void start('relay')} />
            <Button title="挂断" onPress={hangUp} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {ROUTES.map(([route, name]) => (
              <Button key={route} title={state.available.includes(route) ? name : `${name}（无）`} on={state.inCall && state.route === route} onPress={() => audio.setRoute(route)} />
            ))}
          </View>
          <Text style={{ color: '#ccc' }}>
            当前输出：{state.inCall ? state.route : '未通话'}　贴耳熄屏：{state.proximity ? '开' : '关'}　中转已发 {pieces} 段
          </Text>
        </ScrollView>
      </SafeAreaView>
    </SafeAreaProvider>
  )
}
