/**
 * Android grants nothing by itself: every permission is the person's answer to a question the system asks. So that the questions do
 * not come up one by one in the middle of things, all are asked once, at the first start.
 */
import { PermissionsAndroid, Platform, type Permission } from 'react-native'
import { Alerts, onNative } from '../native'

export async function askAtFirstStart(): Promise<void> {
  if (!(await Alerts.firstStart())) return
  const version = Number(Platform.Version)
  const wanted: Permission[] = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO]
  if (version >= 31) wanted.push(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT)
  if (version >= 33) wanted.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)
  await PermissionsAndroid.requestMultiple(wanted)
  // Running while the phone sleeps is a question of its own screen: wait until the app is in front again.
  if (await Alerts.batteryExempt()) return
  await new Promise<void>((done) => {
    const back = () => {
      clearTimeout(limit)
      off()
      done()
    }
    const off = onNative('chatBack', back)
    const limit = setTimeout(back, 60_000)
    Alerts.askBattery()
  })
}
