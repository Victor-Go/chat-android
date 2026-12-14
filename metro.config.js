const path = require('node:path')
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config')

const root = __dirname
const shared = path.join(root, 'chat-front', 'src') + path.sep
const platform = (file) => ({ type: 'sourceFile', filePath: path.join(root, 'src', 'platform', file) })

/**
 * The shared sources (the chat-front submodule) are used as they are. What only a browser has is swapped here, at resolution time, so that
 * the web page needs no change.
 */
const config = {
  resolver: {
    // Never a second copy of a library: the shared sources take theirs from this app's node_modules.
    blockList: /[\\/]chat-front[\\/](node_modules|dist)[\\/].*/,
    resolveRequest(context, name, platformName) {
      const fromShared = context.originModulePath.startsWith(shared)
      if (name === '@serenity-kit/opaque') return platform('opaque.ts')
      if (fromShared && name === '@noble/hashes/argon2.js') return platform('argon2.ts')
      const bare = !name.startsWith('.') && !path.isAbsolute(name)
      const from = fromShared && bare ? { ...context, originModulePath: path.join(root, 'index.js') } : context
      return context.resolveRequest(from, name, platformName)
    },
  },
}

module.exports = mergeConfig(getDefaultConfig(root), config)
