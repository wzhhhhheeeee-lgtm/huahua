import assert from 'node:assert/strict'
import type { IncomingMessage } from 'node:http'
import { test } from 'node:test'
import { frameCommand, inputCommand, isLocalGameRequest } from '../backend/desktopMode.ts'

function request(host: string, origin: string, remoteAddress = '127.0.0.1', forwarded?: string) {
  return {
    headers: { host, origin, 'content-type': 'application/json', 'x-forwarded-for': forwarded },
    socket: { remoteAddress },
  } as IncomingMessage
}

test('desktop bridge accepts same-origin loopback requests only', () => {
  assert.equal(isLocalGameRequest(request('localhost:5173', 'http://localhost:5173')), true)
  assert.equal(isLocalGameRequest(request('127.0.0.1:5173', 'http://127.0.0.1:5173')), true)
  assert.equal(isLocalGameRequest(request('[::1]:5173', 'http://[::1]:5173', '::1')), true)
  assert.equal(isLocalGameRequest(request('localhost:5173', 'https://external.example')), false)
  assert.equal(isLocalGameRequest(request('external.example', 'http://external.example')), false)
  assert.equal(isLocalGameRequest(request('localhost:5173', 'http://localhost:5173', '192.168.1.2')), false)
  assert.equal(isLocalGameRequest(request('localhost:5173', 'http://localhost:5173', '127.0.0.1', '192.168.1.2')), false)
})

test('desktop input relays movement and numbered actions with explicit focus', () => {
  const input = { sequence: 3, focused: true, left: false, right: true, jump: 1, reset: 0, drop: 1, carry: 2 }
  assert.equal(inputCommand(input), 'input 3 1 0 1 1 0 1 2')
  assert.equal(inputCommand({ ...input, sequence: 4, focused: false, right: false }), 'input 4 0 0 0 1 0 1 2')
  assert.throws(() => inputCommand({ ...input, sequence: 1.5 }))
  assert.throws(() => inputCommand({ ...input, drop: '1\nstop' }))
  assert.throws(() => inputCommand({ ...input, focused: 'true' }))
  assert.throws(() => inputCommand({ ...input, carry: -1 }))
})

test('desktop frame commands carry numeric bounds and tab visibility only', () => {
  const frame = {
    x: 100, y: 200, width: 600, height: 420, scale: 1.25,
    windowX: 94, windowY: 90, windowWidth: 612, windowHeight: 544,
  }
  assert.equal(frameCommand(frame), 'frame 100 200 600 420 1.25 94 90 612 544 1')
  assert.equal(frameCommand({ ...frame, visible: false }), 'frame 100 200 600 420 1.25 94 90 612 544 0')
  assert.throws(() => frameCommand({ ...frame, x: '1\nstop' }))
  assert.throws(() => frameCommand({ ...frame, scale: Infinity }))
  assert.throws(() => frameCommand({ ...frame, width: -600 }))
})
