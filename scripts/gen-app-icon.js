// 生成应用图标 build/icon.png：256x256，粉色渐变圆 + 白色音符（托盘图标的放大版）
const zlib = require('zlib')
const fs = require('fs')
const path = require('path')

const W = 256
const H = 256
const S = 8 // 相对 32x32 托盘图标的放大倍数

function inCircle(x, y) {
  const dx = x - 15.5 * S
  const dy = y - 15.5 * S
  return dx * dx + dy * dy <= 14.5 * S * 14.5 * S
}

function inNote(x, y) {
  if (x >= 17 * S && x <= 19 * S && y >= 8 * S && y <= 20 * S) return true
  const dx = (x - 14.5 * S) / (4.5 * S)
  const dy = (y - 21 * S) / (3.2 * S)
  if (dx * dx + dy * dy <= 1) return true
  if (x > 19 * S && x <= 23 * S && y >= 8 * S && y <= 12 * S && y - 8 * S >= (x - 19 * S) * 0.8)
    return true
  return false
}

const raw = Buffer.alloc(H * (1 + W * 4))
for (let y = 0; y < H; y++) {
  const row = y * (1 + W * 4)
  raw[row] = 0
  for (let x = 0; x < W; x++) {
    const i = row + 1 + x * 4
    if (inCircle(x, y)) {
      if (inNote(x, y)) {
        raw[i] = 255; raw[i + 1] = 255; raw[i + 2] = 255; raw[i + 3] = 255
      } else {
        // 简单对角渐变：粉 → 紫
        const t = (x + y) / (W + H)
        raw[i] = Math.round(255 - t * 113)
        raw[i + 1] = Math.round(126 - t * 19)
        raw[i + 2] = Math.round(182 + t * 73)
        raw[i + 3] = 255
      }
    } else {
      raw[i + 3] = 0
    }
  }
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(zlib.crc32(body) >>> 0)
  return Buffer.concat([len, body, crc])
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(W, 0)
ihdr.writeUInt32BE(H, 4)
ihdr[8] = 8
ihdr[9] = 6
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0))
])

const out = path.join(__dirname, '..', 'build', 'icon.png')
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, png)
console.log('written', out, png.length, 'bytes')
