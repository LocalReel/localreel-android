import assert from 'node:assert/strict'
import test from 'node:test'

import { detectDeviceArch } from './deviceArchPure.ts'

test('device architecture honors native/injected hints before runtime heuristics', () => {
  assert.equal(detectDeviceArch({ nativeArch: 'x86_64', processArch: 'arm64' }), 'x64')
  assert.equal(detectDeviceArch({ injectedArch: 'aarch64', processArch: 'x64' }), 'arm64')
  assert.equal(detectDeviceArch({ processArch: 'x64', platformConstants: { Fingerprint: 'arm64-device' } }), 'x64')
  assert.equal(detectDeviceArch({ platformConstants: { Fingerprint: 'google/sdk_gphone64_x86_64/emu:15', Model: 'sdk_gphone64_x86_64' } }), 'x64')
  assert.equal(detectDeviceArch({ platformConstants: { Model: 'Pixel 9', Fingerprint: 'google/tokay/tokay:15/AP4A', Release: '15' } }), 'arm64')
  assert.equal(detectDeviceArch({ platformConstants: { Fingerprint: 'generic/x86/thing' } }), 'x86')
  assert.equal(detectDeviceArch({ expoExtra: { deviceArch: 'x64' } }), 'x64')
})
