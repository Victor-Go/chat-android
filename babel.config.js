module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: ['./babel/import-meta.js'],
  // A release writes nothing to the system log.
  env: { production: { plugins: ['transform-remove-console'] } },
}
