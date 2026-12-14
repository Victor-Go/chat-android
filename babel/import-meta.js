// The shared sources are built by Vite and read `import.meta.env` and `import.meta.hot`, which Hermes does not have.
module.exports = function importMeta({ types: t }) {
  const env = { PROD: true, DEV: false }
  for (const [k, v] of Object.entries(process.env)) if (k.startsWith('VITE_')) env[k] = v
  return {
    name: 'import-meta',
    visitor: {
      MetaProperty(path) {
        if (path.node.meta.name !== 'import') return
        path.replaceWith(t.valueToNode({ env, url: '' }))
      },
    },
  }
}
