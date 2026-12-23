export interface WorldInfo {
  id: number
  name: string
  subtitle: string
  range: readonly [number, number]
  tone: 'emerald' | 'sky' | 'magenta' | 'amber'
}

export interface LevelMetaEntry {
  worldId: number
  tag: string
  note: string
}

export const WORLDS: readonly WorldInfo[] = [
  { id: 1, name: '窗域启程', subtitle: '双窗拼桥 · 挤水入门', range: [1, 5], tone: 'emerald' },
  { id: 2, name: '疾风高架', subtitle: '加速冲刺 · 弹簧分支', range: [6, 10], tone: 'sky' },
  { id: 3, name: '霓虹彩环', subtitle: '粉球拍击 · 鼓点节拍', range: [11, 15], tone: 'magenta' },
  { id: 4, name: '石塔棘谷', subtitle: '蹬墙攀爬 · 锯刃棘谷', range: [16, 20], tone: 'amber' },
  { id: 5, name: '桶炮节拍', subtitle: '木桶炮发射 · 熔炉奔走', range: [21, 25], tone: 'amber' },
  { id: 6, name: '跨窗终章', subtitle: '全机关合奏 · 终极星门', range: [26, 30], tone: 'magenta' },
]

export const LEVEL_META: Record<number, LevelMetaEntry> = {
  1: { worldId: 1, tag: '拼桥 · 粉球秘窟', note: '保留断桥挡风主路，新增高空弹簧加速、粉球云桥与紫刺暗炮秘窟' },
  2: { worldId: 1, tag: '挤水 · 潮汐回廊', note: '挤水显影主路之外，新增透视粉球、慢速激光、蹬墙双塔与暗炮回廊' },
  3: { worldId: 1, tag: '星泉 · 乐园', note: '叠窗取钥接泉主路之外，右侧新增节拍、脆块、激光与暗藏木桶炮乐园' },
  4: { worldId: 1, tag: '踩怪 · 拼桥透视', note: '踩扁小怪铺绿桥乘升降梯，叠窗显影隐藏弹簧与粉球奖励路线' },
  5: { worldId: 1, tag: '脆块 · 挡风透视', note: '趁云块坠落前连跳挡风，叠窗照出隐藏加速带与高空粉球' },

  6: { worldId: 2, tag: '加速 · 双线透视', note: '冲刺飞越绿桥，叠窗显影上路隐藏加速带与粉球奖励线' },
  7: { worldId: 2, tag: '弹簧 · 挡风透视', note: '借斜向弹簧遮挡横风，叠窗显影隐藏跳台与弹射弹簧' },
  8: { worldId: 2, tag: '双轨 · 拼桥透视', note: '上路叠窗照出隐藏加速跑道，下路贴窗缝合安全绿桥' },
  9: { worldId: 2, tag: '潮汐 · 暗炮加速', note: '挤水登高放水显影隐藏加速带，结尾暗炮直飞终点' },
  10: { worldId: 2, tag: '冲刺 · 透视星泉', note: '加速越过无人机并透视粉球弹簧，接通星泉冲向星门' },

  11: { worldId: 3, tag: '粉球 · 挡风透视', note: '叠窗显影隐藏粉球与补给台，后半段挡住横风连拍过关' },
  12: { worldId: 3, tag: '激光 · 拼桥透视', note: '工具窗减速光束并铺通绿桥，叠窗显影隐藏粉球与弹簧' },
  13: { worldId: 3, tag: '透视 · 挡风暗炮', note: '边照隐藏粉球边挡住高空横风，结尾暗炮直飞终点' },
  14: { worldId: 3, tag: '节拍 · 拼桥透视', note: '拼好绿桥衔接红蓝鼓点，叠窗照出隐藏粉球与弹簧' },
  15: { worldId: 3, tag: '狂想 · 拼桥星泉', note: '绿桥、慢速激光、透视粉球与暗炮齐聚星泉终局' },

  16: { worldId: 4, tag: '蹬墙 · 挡风透视', note: '贴墙蹬跳攀升并挡住井口横风，叠窗照出隐藏弹簧跳板' },
  17: { worldId: 4, tag: '紫刺 · 拼桥透视', note: '弹跳紫刺配中段绿桥缝合，叠窗显影隐藏高台与粉球' },
  18: { worldId: 4, tag: '锯轨 · 挡风慢速', note: '移窗同时挡风与减速电锯，叠窗照出隐藏弹簧跃上高台' },
  19: { worldId: 4, tag: '潮汐 · 暗炮紫刺', note: '挤水浮过刺床放水显影跳板，暗藏粉球与木桶炮加速' },
  20: { worldId: 4, tag: '棘路 · 透视星泉', note: '绿桥、紫刺、电锯、透视粉球与蹬墙接星泉收官' },

  21: { worldId: 5, tag: '木桶炮 · 拼桥透视', note: '绿桥稳渡前段，叠窗显影隐藏木桶炮与高空落点连发' },
  22: { worldId: 5, tag: '逆风 · 暗弹炮阵', note: '工具窗盖风口稳射炮弹，叠窗照出隐藏弹簧与安全台' },
  23: { worldId: 5, tag: '节拍 · 拼桥透视', note: '铺绿桥衔接鼓点脆块，叠窗照出隐藏加速带与粉球' },
  24: { worldId: 5, tag: '透视 · 挡风暗炮', note: '重叠窗口显影隐藏落点、粉球与二号暗炮，同时挡风' },
  25: { worldId: 5, tag: '熔炉 · 拼桥透视', note: '铺桥减速锯轨并显影加速带与粉球，穿梭升降节拍台' },

  26: { worldId: 6, tag: '踩怪 · 加速挡风', note: '踩怪、挡风加速、绿桥与透视弹簧钥匙台合奏' },
  27: { worldId: 6, tag: '粉球 · 拼桥棘宫', note: '绿桥接透视粉球、慢速激光、紫刺、电锯与暗炮' },
  28: { worldId: 6, tag: '潮汐 · 双暗炮塔', note: '挤水入炮飞上隐藏加速带，放水照出二号暗炮与钥匙台' },
  29: { worldId: 6, tag: '四象 · 全窗交响', note: '拼桥、挡风、透视粉球弹簧与慢速锯刃激光无缝交汇' },
  30: { worldId: 6, tag: '终极 · 全窗大典', note: '全机关 × 全窗口技巧的终极盛典！' },
}

export function getWorldForLevel(levelId: number): WorldInfo {
  return WORLDS.find((world) => levelId >= world.range[0] && levelId <= world.range[1]) ?? WORLDS[0]!
}
