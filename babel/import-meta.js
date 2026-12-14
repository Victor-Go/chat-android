// The shared sources are built by Vite and read `import.meta.env` and `import.meta.hot`, which Hermes does not have.
module.exports = function importMeta({ types: t }) {
  const env = { PROD: true, DEV: false }
  for (const [k, v] of Object.entries(process.env)) if (k.startsWith('VITE_')) env[k] = v
  // In the shared sources only: Hermes has no Blob of bytes and no object URLs, so those two names go to the app's stand-ins.
  const shared = (state) => /[\\/]chat-front[\\/]src[\\/]/.test(state.filename || '')
  const global = (name) => t.memberExpression(t.identifier('globalThis'), t.identifier(name))
  return {
    name: 'import-meta',
    visitor: {
      NewExpression(path, state) {
        if (shared(state) && t.isIdentifier(path.node.callee, { name: 'Blob' })) path.node.callee = global('__ChatBlob')
      },
      MemberExpression(path, state) {
        const { object, property } = path.node
        if (shared(state) && t.isIdentifier(object, { name: 'URL' }) && /^(create|revoke)ObjectURL$/.test(property.name ?? '')) path.node.object = global('__objectUrls')
      },
      MetaProperty(path) {
        if (path.node.meta.name !== 'import') return
        path.replaceWith(t.valueToNode({ env, url: '' }))
      },
    },
  }
}
