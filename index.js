import './src/platform/polyfills'
import { AppRegistry } from 'react-native'
import App from './src/ui/Root'
import { name as appName } from './app.json'

AppRegistry.registerComponent(appName, () => App)
