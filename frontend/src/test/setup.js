import '@testing-library/jest-dom/vitest'

// Independent test files must not sign each other out via Node's shared channel.
if (window.BroadcastChannel) {
  const NativeChannel = window.BroadcastChannel
  const scope = crypto.randomUUID()
  window.BroadcastChannel = class extends NativeChannel {
    constructor(name) { super(scope + ':' + name) }
  }
}
