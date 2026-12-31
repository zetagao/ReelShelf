'use strict'
const tr = require('./locale.js')
const f = require('node:fs/promises'),
  path = require('node:path')
const { spawn, execFile } = require('node:child_process')
const lib = require('./library.cjs')
const executable = path.join(__dirname, 'ReelMedia')
function run(args, { signal, input, timeout = 45000 } = {}) {
  return new Promise((resolve, reject) => {
    const task = execFile(
      executable,
      args,
      { timeout, signal, maxBuffer: 8 * 1024 * 1024 },
      (e, stdout) => {
        if (e) return reject(Error(tr('本机媒体引擎无法读取此素材，请确认文件和编码')))
        try {
          resolve(JSON.parse(stdout))
        } catch {
          reject(Error(tr('媒体分析未返回结果')))
        }
      }
    )
    task.stdin.on('error', () => {})
    task.stdin.end(input)
  })
}
async function nativePlay(x, start, notice) {
  await lib.live(x)
  const p = spawn(executable, ['play', x.path, String(Math.max(0, +start || 0))], { stdio: 'ignore' })
  p.on('error', () => notice(tr('无法启动本机播放器')))
  p.on('exit', (code) => {
    if (code) notice(tr('AVFoundation 无法播放此文件，可尝试生成代理'))
  })
  p.unref()
}
async function pictures(x, ratios) {
  if (
    !Array.isArray(ratios) ||
    !ratios.length ||
    ratios.length > 12 ||
    ratios.some((n) => !Number.isFinite(n) || n < 0 || n > 1)
  )
    throw Error(tr('无效的画面位置'))
  await lib.live(x)
  const data = await run(['frames', x.path, ratios.join(',')])
  await lib.live(x)
  return data
}
async function waveform(dir, x, signal) {
  const file = path.join(dir, lib.keyOf(x.stamp) + '.json')
  try {
    return JSON.parse(await f.readFile(file, 'utf8'))
  } catch {}
  await lib.live(x)
  const bars = await run(['wave', x.path], { signal, timeout: 180000 })
  await lib.live(x)
  if (bars.length) lib.save(file, bars)
  return bars
}
const lexicon = {
  person: '人物',
  human: '人物',
  people: '人物',
  portrait: '人物 肖像',
  face: '人脸',
  selfie: '自拍',
  clothing: '服装',
  shirt: '衬衫',
  fashion: '时尚',
  crowd: '人群',
  group: '多人',
  child: '儿童',
  baby: '婴儿',
  hand: '手部',
  hair: '头发',
  smile: '笑容',
  glasses: '眼镜',
  hat: '帽子',
  suit: '西装',
  dress: '裙装',
  jacket: '外套',
  sports: '运动',
  running: '跑步',
  walking: '行走',
  dance: '舞蹈',
  fitness: '健身',
  stage: '舞台',
  concert: '演出',
  musical_instrument: '乐器',
  office: '办公室',
  business: '商务',
  desk: '办公桌',
  workstation: '工位',
  whiteboard: '白板',
  meeting: '会议',
  conference_room: '会议室',
  classroom: '教室',
  indoor: '室内',
  indoors: '室内',
  room: '房间 室内',
  kitchen: '厨房',
  living_room: '客厅',
  bedroom: '卧室',
  interior_design: '室内',
  chair: '椅子',
  table: '桌子',
  sofa: '沙发',
  book: '书籍',
  computer: '电脑',
  laptop: '笔记本电脑',
  electronics: '电子设备',
  monitor: '显示器',
  screen: '屏幕',
  phone: '手机',
  screenshot: '截图',
  document: '文档',
  chart: '图表',
  diagram: '图示',
  text: '文字',
  logo: '标志',
  poster: '海报',
  art: '艺术',
  cartoon: '动画',
  illustration: '插画',
  painting: '绘画',
  abstract: '抽象',
  food: '食物 美食',
  drink: '饮料',
  fruit: '水果',
  coffee: '咖啡',
  restaurant: '餐厅',
  plant: '植物',
  animal: '动物',
  cat: '猫',
  dog: '狗',
  bird: '鸟',
  fish: '鱼',
  horse: '马',
  nature: '自然',
  outdoor: '户外',
  outdoors: '户外',
  landscape: '风景',
  scenery: '风景',
  mountain: '山脉',
  mountain_range: '山脉',
  snow: '雪景',
  winter: '冬天',
  tree: '树木',
  forest: '森林',
  field: '田野',
  grass: '草地',
  flower: '花朵',
  garden: '花园',
  park: '公园',
  sky: '天空',
  sun: '太阳',
  cloud: '云',
  clouds: '云',
  sunset: '日落',
  sunrise: '日出',
  dusk: '黄昏',
  night: '夜景',
  moon: '月亮',
  star: '星空',
  light: '灯光',
  lights: '灯光',
  water: '水',
  sea: '海洋',
  ocean: '海洋',
  lake: '湖泊',
  beach: '海滩',
  coast: '海岸',
  river: '河流',
  waterfall: '瀑布',
  rain: '雨天',
  desert: '沙漠',
  horizon: '地平线',
  aerial: '航拍',
  aerial_view: '航拍',
  city: '城市',
  cityscape: '城市',
  urban: '城市',
  architecture: '建筑',
  building: '建筑',
  skyscraper: '高楼',
  tower: '塔',
  house: '房屋',
  bridge: '桥梁',
  street: '街道',
  road: '道路',
  highway: '公路',
  traffic: '交通',
  vehicle: '车辆',
  car: '汽车',
  airplane: '飞机',
  train: '火车',
  boat: '船',
  bicycle: '自行车',
  motorcycle: '摩托车',
  black_and_white: '黑白'
}
function concepts(raw) {
  const words = new Set(raw.hints)
  for (const label of raw.labels) {
    const key = label.toLowerCase().replaceAll(' ', '_')
    const mapped =
      lexicon[key] ||
      key
        .split('_')
        .map((k) => lexicon[k])
        .filter(Boolean)
        .join(' ')
    if (mapped) for (const t of mapped.split(' ')) words.add(t)
  }
  const tags = [...words].filter(Boolean)
  return { ...raw, tags, search: [...tags, ...raw.labels, raw.text].join(' ').toLowerCase() }
}
async function recognize(x, signal) {
  await lib.live(x)
  const result = concepts(await run(['recognize', x.path], { signal, timeout: 90000 }))
  await lib.live(x)
  return result
}
async function semantic(items, query) {
  const q = String(query).trim().toLowerCase().slice(0, 120)
  if (!q) return []
  const data = items.filter((x) => x.vision)
  const vocab = [...new Set(data.flatMap((x) => [...x.vision.tags, ...x.vision.labels]))].slice(0, 2600)
  const scores = await run(['semantic', q], { input: JSON.stringify(vocab) }).catch(() => ({}))
  const aliases = {
    两个人: '双人',
    两人: '双人',
    二人: '双人',
    人像: '人物',
    男人: '人物',
    女人: '人物',
    面部: '人脸',
    特写: '面部特写',
    夜晚: '夜景',
    夜间: '夜景',
    背后: '侧身或背影',
    背影: '侧身或背影',
    城市夜景: '城市 夜景',
    对话: '双人',
    聊天: '双人',
    雪山: '雪景 山脉',
    大海: '海洋',
    大楼: '建筑',
    街头: '街道',
    写字楼: '办公室',
    日落: '日落',
    灰色衣服: '灰衣',
    灰色上衣: '灰衣'
  }
  let normalized = q.replace(/([灰白黑红蓝绿黄])色?(?:衣服|上衣|衬衫|外套)/g, '$1衣')
  for (const [word, target] of Object.entries(aliases)) if (q.includes(word)) normalized += ' ' + target
  const exact = new Set(vocab.filter((w) => normalized.includes(w)))
  for (const token of q.split(/\s+/)) if (token.length > 1) exact.add(token)
  const result = []
  for (const x of data) {
    const v = x.vision
    const hits = [...exact].filter((w) => v.search.includes(w))
    const close = Math.max(0, ...v.tags.concat(v.labels).map((w) => Number(scores[w]) || 0))
    const score = hits.length + close
    if (hits.length || close >= 0.47) result.push({ id: x.id, score })
  }
  return result.sort((a, b) => b.score - a.score).map((r) => r.id)
}
function flat(image) {
  const pixels = image.resize({ width: 24, height: 16 }).toBitmap()
  let bright = 0,
    dark = 0
  for (let i = 0; i < pixels.length; i += 4) {
    const l = (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3
    if (l < 15) dark++
    if (l > 238) bright++
  }
  return Math.max(dark, bright) > (pixels.length / 4) * 0.93
}
module.exports = { pictures, waveform, recognize, concepts, semantic, nativePlay, flat }
