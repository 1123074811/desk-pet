// 生成托盘图标 resources/tray.png：32x32 粉色圆形 + 白色音符
const zlib = require('zlib')
const fs = require('fs')
const path = require('path')

const W = 32
const H = 32

function inCircle(x, y) {
  const dx = x - 15.5
  const dy = y - 15.5
  return dx * dx + dy * dy <= 14.5 * 14.5
}

// 简易音符形状：符杆 + 符头
function inNote(x, y) {
  // 符杆：x 17-19, y 8-20
  if (x >= 17 && x <= 19 && y >= 8 && y <= 20) return true
  // 符头：椭圆中心 (14.5, 21)
  const dx = (x - 14.5) / 4.5
  const dy = (y - 21) / 3.2
  if (dx * dx + dy * dy <= 1) return true
  // 符尾：x 19-23, y 8-12 斜块
  if (x > 19 && x <= 23 && y >= 8 && y <= 12 && y - 8 >= (x - 19) * 0.8) return true
  return false
}

const raw = Buffer.alloc(H * (1 + W * 4))
for (let y = 0; y < H; y++) {
  const row = y * (1 + W * 4)
  raw[row] = 0 // filter: none
  for (let x = 0; x < W; x++) {
    const i = row + 1 + x * 4
    if (inCircle(x, y)) {
      if (inNote(x, y)) {
        raw[i] = 255; raw[i + 1] = 255; raw[i + 2] = 255; raw[i + 3] = 255
      } else {
        raw[i] = 255; raw[i + 1] = 126; raw[i + 2] = 182; raw[i + 3] = 255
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
ihdr[8] = 8 // bit depth
ihdr[9] = 6 // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0))
])

const out = path.join(__dirname, '..', 'resources', 'tray.png')
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, png)
console.log('written', out, png.length, 'bytes')
