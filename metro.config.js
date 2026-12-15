const path = require('node:path')
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config')

const root = __dirname
const shared = path.join(root, 'chat-front', 'src') + path.sep
const platform = (file) => ({ type: 'sourceFile', filePath: path.join(root, 'src', 'platform', file) })

const SWAP = {
  'chat/clientInfo': 'clientInfo.ts',
  'chat/image': 'image.ts',
  'chat/sound': 'sound.ts',
  'chat/voicePlayer': 'voicePlayer.ts',
  'chat/workers/client': 'powClient.ts',
  'chat/net/relayAudio': 'relayAudio.ts',
}

/**
 * The shared sources (the chat-front submodule) are used as they are. What only a browser has is swapped here, at resolution time, so that
 * the web page needs no change.
 */
const config = {
  // The build variables are written into the code: a change of them must not meet an earlier transform.
  cacheVersion: JSON.stringify(Object.entries(process.env).filter(([k]) => k.startsWith('VITE_')).sort()),
  resolver: {
    // Never a second copy of a library: the shared sources take theirs from this app's node_modules.
    blockList: /[\\/]chat-front[\\/](node_modules|dist)[\\/].*/,
    resolveRequest(context, name, platformName) {
      const fromShared = context.originModulePath.startsWith(shared)
      if (name === '@serenity-kit/opaque') return platform('opaque.ts')
      if (fromShared && name === '@noble/hashes/argon2.js') return platform('argon2.ts')
      // Modules of the shared sources that need a browser: the app's own version, with the same exports.
      // Whoever imports one (the app's own screens too, so that there is only ever one), except the stand-in wrapping the original.
      const target = /^\.{1,2}\//.test(name) ? path.resolve(path.dirname(context.originModulePath), name) : ''
      const inPlatform = context.originModulePath.startsWith(path.join(root, 'src', 'platform') + path.sep)
      const swapped = !inPlatform && target.startsWith(shared) ? target.slice(shared.length).split(path.sep).join('/') : ''
      if (Object.hasOwn(SWAP, swapped)) return platform(SWAP[swapped])
      const bare = !name.startsWith('.') && !path.isAbsolute(name)
      const from = fromShared && bare ? { ...context, originModulePath: path.join(root, 'index.js') } : context
      return context.resolveRequest(from, name, platformName)
    },
  },
}

module.exports = mergeConfig(getDefaultConfig(root), config)
