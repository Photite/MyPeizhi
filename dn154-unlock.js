/* dn154-unlock.js — Loon 全功能解锁脚本
 *
 * 覆盖：
 *   request  阶段  /api/video/video/play-time      伪造成功响应，观看进度不上报 → 长视频/短剧次数不累计
 *   response 阶段  /api/member/member/index        VIP 等级、长视频/短剧/直播额度全部拉满
 *                  /api/live/room/join              surplus_time → 86399、out → false，并自动替 App 退房
 *                  其余接口                        通用规则：is_vip/锁定/额度等字段就地修正
 *
 * 响应体是 AES-256-CBC 加密的，脚本内解密 → 改写 → 按原格式重新加密。
 */

const SALT = 'jhfs65fgdg*&hgfdffgf#D';
const KEY_HEX = '2b7e151628aed2a6abf7158809cf4f3c762e7160f38b4da56a784d9045190cfe';
const IV_HEX = '000102030405060708090a0b0c0d0e0f';

const BIG = 999999;                 // 每日次数类额度
const MAX_SURPLUS = 86399;          // 直播剩余秒数
const BIG_COIN = 99999999;          // 余额/积分/金币
const VIP_UNTIL = '2099-12-31 23:59:59';
const MAX_LEVEL = 9;
const VIP_NAME = '超级会员';

/* ======================= MD5 ======================= */
function md5(str) {
  const K = [], S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,
    4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
  const utf8 = unescape(encodeURIComponent(str));
  const n = utf8.length;
  const blk = [];
  for (let i = 0; i < n; i++) blk[i >> 2] |= utf8.charCodeAt(i) << ((i % 4) * 8);
  const words = (((n + 8) >> 6) + 1) * 16;
  for (let i = 0; i < words; i++) blk[i] |= 0;
  blk[n >> 2] |= 0x80 << ((n % 4) * 8);
  const bits = n * 8;
  blk[words - 2] = bits | 0;
  blk[words - 1] = Math.floor(bits / 4294967296) | 0;
  let a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476;
  for (let i = 0; i < words; i += 16) {
    const oa = a, ob = b, oc = c, od = d;
    for (let j = 0; j < 64; j++) {
      let f, g;
      if (j < 16) { f = (b & c) | (~b & d); g = j; }
      else if (j < 32) { f = (d & b) | (~d & c); g = (5 * j + 1) % 16; }
      else if (j < 48) { f = b ^ c ^ d; g = (3 * j + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * j) % 16; }
      const t = d; d = c; c = b;
      const s = S[j];
      const x = (a + f + K[j] + (blk[i + g] | 0)) | 0;
      b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
      a = t;
    }
    a = (a + oa) | 0; b = (b + ob) | 0; c = (c + oc) | 0; d = (d + od) | 0;
  }
  const out = [a, b, c, d];
  let hex = '';
  for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) hex += ((out[i] >> (k * 8)) & 0xff).toString(16).padStart(2, '0');
  return hex;
}

/* ======================= AES-256-CBC ======================= */
const SBOX = [], INV_SBOX = [], RCON = [];
function mul(a, b) {
  let r = 0;
  while (b) { if (b & 1) r ^= a; a = ((a << 1) ^ (a & 0x80 ? 0x11b : 0)) & 0xffff; b >>= 1; }
  return r & 0xff;
}
(function () {
  SBOX[0] = 0x63;
  for (let i = 1; i < 256; i++) {
    let inv = 0;
    for (let j = 1; j < 256; j++) { if (mul(i, j) === 1) { inv = j; break; } }
    let s = inv, r = inv;
    for (let k = 1; k <= 4; k++) { r = ((r << 1) | (r >>> 7)) & 0xff; s ^= r; }
    SBOX[i] = (s ^ 0x63) & 0xff;
  }
  for (let i = 0; i < 256; i++) INV_SBOX[SBOX[i]] = i;
  let rc = 1;
  for (let i = 0; i < 15; i++) { RCON[i] = rc; rc = mul(rc, 2); }
})();
function subWord(w) {
  return ((SBOX[(w >>> 24) & 0xff] << 24) | (SBOX[(w >>> 16) & 0xff] << 16) |
    (SBOX[(w >>> 8) & 0xff] << 8) | SBOX[w & 0xff]) >>> 0;
}
function rotWord(w) { return ((w << 8) | (w >>> 24)) >>> 0; }
function xtime(a) { return ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff; }
function expandKey(key) {
  const Nk = key.length / 4, Nr = Nk + 6, w = [];
  for (let i = 0; i < Nk; i++) w[i] = ((key[4*i]<<24)|(key[4*i+1]<<16)|(key[4*i+2]<<8)|key[4*i+3])>>>0;
  for (let i = Nk; i < 4 * (Nr + 1); i++) {
    let t = w[i - 1];
    if (i % Nk === 0) t = (subWord(rotWord(t)) ^ (RCON[i / Nk - 1] << 24)) >>> 0;
    else if (Nk > 6 && i % Nk === 4) t = subWord(t);
    w[i] = (w[i - Nk] ^ t) >>> 0;
  }
  return { w, Nr };
}
function addRoundKey(s, w, round) {
  for (let c = 0; c < 4; c++) {
    const k = w[round * 4 + c];
    s[4*c] ^= (k>>>24)&0xff; s[4*c+1] ^= (k>>>16)&0xff; s[4*c+2] ^= (k>>>8)&0xff; s[4*c+3] ^= k&0xff;
  }
}
function subBytes(s) { for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]]; }
function invSubBytes(s) { for (let i = 0; i < 16; i++) s[i] = INV_SBOX[s[i]]; }
function shiftRows(s) {
  let t;
  t=s[1]; s[1]=s[5]; s[5]=s[9]; s[9]=s[13]; s[13]=t;
  t=s[2]; s[2]=s[10]; s[10]=t; t=s[6]; s[6]=s[14]; s[14]=t;
  t=s[3]; s[3]=s[15]; s[15]=s[11]; s[11]=s[7]; s[7]=t;
}
function invShiftRows(s) {
  let t;
  t=s[13]; s[13]=s[9]; s[9]=s[5]; s[5]=s[1]; s[1]=t;
  t=s[2]; s[2]=s[10]; s[10]=t; t=s[6]; s[6]=s[14]; s[14]=t;
  t=s[3]; s[3]=s[7]; s[7]=s[11]; s[11]=s[15]; s[15]=t;
}
function mixColumns(s) {
  for (let c = 0; c < 4; c++) {
    const i = 4*c, a0=s[i], a1=s[i+1], a2=s[i+2], a3=s[i+3];
    s[i]   = xtime(a0) ^ (xtime(a1)^a1) ^ a2 ^ a3;
    s[i+1] = a0 ^ xtime(a1) ^ (xtime(a2)^a2) ^ a3;
    s[i+2] = a0 ^ a1 ^ xtime(a2) ^ (xtime(a3)^a3);
    s[i+3] = (xtime(a0)^a0) ^ a1 ^ a2 ^ xtime(a3);
  }
}
function invMixColumns(s) {
  for (let c = 0; c < 4; c++) {
    const i = 4*c, a0=s[i], a1=s[i+1], a2=s[i+2], a3=s[i+3];
    s[i]   = mul(a0,14)^mul(a1,11)^mul(a2,13)^mul(a3,9);
    s[i+1] = mul(a0,9)^mul(a1,14)^mul(a2,11)^mul(a3,13);
    s[i+2] = mul(a0,13)^mul(a1,9)^mul(a2,14)^mul(a3,11);
    s[i+3] = mul(a0,11)^mul(a1,13)^mul(a2,9)^mul(a3,14);
  }
}
function encryptBlock(inB, ks) {
  const { w, Nr } = ks, s = inB.slice(0);
  addRoundKey(s, w, 0);
  for (let r = 1; r < Nr; r++) { subBytes(s); shiftRows(s); mixColumns(s); addRoundKey(s, w, r); }
  subBytes(s); shiftRows(s); addRoundKey(s, w, Nr);
  return s;
}
function decryptBlock(inB, ks) {
  const { w, Nr } = ks, s = inB.slice(0);
  addRoundKey(s, w, Nr);
  for (let r = Nr - 1; r >= 1; r--) { invShiftRows(s); invSubBytes(s); addRoundKey(s, w, r); invMixColumns(s); }
  invShiftRows(s); invSubBytes(s); addRoundKey(s, w, 0);
  return s;
}
function hexToBytes(h) {
  const u = new Uint8Array(h.length / 2);
  for (let i = 0; i < u.length; i++) u[i] = parseInt(h.substr(i * 2, 2), 16);
  return u;
}
function b64ToBytes(b64) {
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
function bytesToB64(u) { let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); }
function utf8Bytes(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
  const esc = unescape(encodeURIComponent(str)), u = new Uint8Array(esc.length);
  for (let i = 0; i < esc.length; i++) u[i] = esc.charCodeAt(i);
  return u;
}
function bytesToUtf8(u) {
  if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(u);
  let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return decodeURIComponent(escape(s));
}
const KEY = hexToBytes(KEY_HEX), IV = hexToBytes(IV_HEX);
function cbcDecrypt(ct, k, iv) {
  const ks = expandKey(k), n = ct.length;
  if (n % 16 !== 0 || n === 0) throw new Error('bad len ' + n);
  const out = new Uint8Array(n);
  let prev = iv;
  for (let off = 0; off < n; off += 16) {
    const dec = decryptBlock(Array.prototype.slice.call(ct.subarray(off, off + 16)), ks);
    for (let i = 0; i < 16; i++) out[off + i] = dec[i] ^ prev[i];
    prev = ct.subarray(off, off + 16);
  }
  const pad = out[n - 1];
  if (pad >= 1 && pad <= 16) return out.subarray(0, n - pad);
  return out;
}
function cbcEncrypt(pt, k, iv) {
  const ks = expandKey(k), padLen = 16 - (pt.length % 16);
  const buf = new Uint8Array(pt.length + padLen);
  buf.set(pt);
  for (let i = 0; i < padLen; i++) buf[pt.length + i] = padLen;
  const out = new Uint8Array(buf.length);
  let prev = iv;
  for (let off = 0; off < buf.length; off += 16) {
    const blk = new Array(16);
    for (let i = 0; i < 16; i++) blk[i] = buf[off + i] ^ prev[i];
    const enc = encryptBlock(blk, ks);
    for (let i = 0; i < 16; i++) out[off + i] = enc[i];
    prev = out.subarray(off, off + 16);
  }
  return out;
}
function decryptData(b64) { return bytesToUtf8(cbcDecrypt(b64ToBytes(b64), KEY, IV)); }
function encryptData(t) { return bytesToB64(cbcEncrypt(utf8Bytes(t), KEY, IV)); }

/* ======================= 通用字段修正 ======================= */
/* 只在明确语义的 key 上动手，避免破坏列表数据结构 */
function fixDeep(node, depth) {
  if (!node || typeof node !== 'object' || depth > 8) return false;
  let changed = false;

  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      if (fixDeep(node[i], depth + 1)) changed = true;
    }
    return changed;
  }

  for (const k of Object.keys(node)) {
    const v = node[k];

    // 会员标记
    if (k === 'is_vip' || k === 'is_ai_vip') {
      if (v !== 1 && v !== true) { node[k] = 1; changed = true; }
      continue;
    }
    if (k === 'is_adm') { if (v !== 1) { node[k] = 1; changed = true; } continue; }
    if (k === 'is_safe_code') { if (v !== 1) { node[k] = 1; changed = true; } continue; }

    // VIP 到期时间
    if (k === 'vip_time' || k === 'ai_vip_time') {
      if (v !== VIP_UNTIL) { node[k] = VIP_UNTIL; changed = true; }
      continue;
    }

    // 会员等级对象
    if (k === 'member_level' && v && typeof v === 'object' && !Array.isArray(v)) {
      if (v.level !== MAX_LEVEL) { v.level = MAX_LEVEL; changed = true; }
      if (v.name !== VIP_NAME) { v.name = VIP_NAME; changed = true; }
      for (const q of ['day_long_video', 'day_short_video', 'day_live_time']) {
        if (Object.prototype.hasOwnProperty.call(v, q) && v[q] !== BIG) { v[q] = BIG; changed = true; }
      }
      if (fixDeep(v, depth + 1)) changed = true;
      continue;
    }

    // 用户等级（会员等级之外的 user_level）
    if (k === 'user_level') {
      if (v !== 99) { node[k] = 99; changed = true; }
      continue;
    }

    // 升级提示：把下一级置空，App 不再提示「升级到 XX」
    if (k === 'next_member_level') {
      if (v !== null) { node[k] = null; changed = true; }
      continue;
    }

    // 长视频/短剧/内容的剩余观看次数（注意是字符串型 "0"）
    if (k === 'surplus_count' || k === 'remain_count' || k === 'free_count' ||
        k === 'left_count' || k === 'watch_count' || k === 'times') {
      const target = (typeof v === 'string') ? String(BIG) : BIG;
      if (v !== target && typeof v !== 'boolean') { node[k] = target; changed = true; }
      continue;
    }

    // 邀请/推荐次数
    if (k === 'recommend_count' || k === 'wait_recommend_count') {
      if (typeof v === 'number' && v < BIG) { node[k] = BIG; changed = true; }
      continue;
    }

    // 小说/漫画完结标记（顺手拉满）
    if (k === 'is_over') {
      if (v !== 1) { node[k] = 1; changed = true; }
      continue;
    }

    // 今日已用统计 → 清零
    if (k === 'stats' && v && typeof v === 'object' && !Array.isArray(v)) {
      for (const q of Object.keys(v)) {
        if (/^day_/.test(q) && typeof v[q] === 'number' && v[q] !== 0) { v[q] = 0; changed = true; }
      }
      if (fixDeep(v, depth + 1)) changed = true;
      continue;
    }

    // 直播额度
    if (k === 'surplus_time') {
      if (v !== MAX_SURPLUS) { node[k] = MAX_SURPLUS; changed = true; }
      // 服务端额度耗尽时只给 surplus_time:"out"，没有 out 字段，这里补一个
      if (!Object.prototype.hasOwnProperty.call(node, 'out')) { node.out = false; changed = true; }
      continue;
    }
    if (k === 'out') { if (v !== false) { node[k] = false; changed = true; } continue; }
    if (k === 'is_out') { if (v !== false) { node[k] = false; changed = true; } continue; }

    // 付费/锁定标记
    if (k === 'need_vip' || k === 'need_pay' || k === 'is_pay' || k === 'pay' ||
        k === 'locked' || k === 'is_lock' || k === 'need_buy') {
      if (v !== false && v !== 0) { node[k] = false; changed = true; }
      continue;
    }
    if (k === 'free' || k === 'is_free') {
      if (v !== true && v !== 1) { node[k] = true; changed = true; }
      continue;
    }

    // 余额/积分/金币
    if (k === 'balance' || k === 'integral' || k === 'coin' || k === 'money') {
      if (typeof v === 'number' && v < BIG_COIN) { node[k] = BIG_COIN; changed = true; }
      continue;
    }

    // 递归
    if (v && typeof v === 'object') {
      if (fixDeep(v, depth + 1)) changed = true;
    }
  }
  return changed;
}

/* ======================= 签名 & 退房 ======================= */
function randStr(n, chars) {
  let s = '';
  for (let i = 0; i < n; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}
function makeNonce(dev) {
  const az = 'abcdefghijklmnopqrstuvwxyz', az09 = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return 'bbf-bhb-' + randStr(2, az) + '-' + randStr(2, az) + '-' + dev + '-' + randStr(5, az09);
}
function signQuery(params) {
  const qs = Object.keys(params).sort().map(function (k) {
    return encodeURIComponent(k) + '=' + encodeURIComponent(String(params[k]));
  }).join('&');
  return { qs: qs, sign: md5(qs + SALT) };
}
function sendRoomOut(origin, dev, auth, cb) {
  const s = signQuery({ nonceStr: makeNonce(dev), signTime: String(Math.floor(Date.now() / 1000)) });
  const url = origin + '/api/live/room/out?' + s.qs + '&sign=' + s.sign;
  const headers = {
    'device-id': dev, 'device-id-source': 'persistent', 'authorization': auth || '',
    'version-name': '1.5.4', 'os': 'ios', 'os-version': '27.3.1',
    'device-name': 'iPhone 17 Pro Max', 'width': '440.0', 'height': '956.0',
    'content-type': 'application/json', 'origin-version': '',
  };
  if (typeof $httpClient === 'undefined' || !$httpClient.post) { cb('no-client'); return; }
  let done = false;
  const once = function (m) { if (!done) { done = true; cb(m); } };
  try {
    $httpClient.post({ url: url, headers: headers, body: '' }, function (err, resp) {
      once(err ? ('err:' + err) : ('ok:' + (resp && resp.status)));
    });
  } catch (e) { once('throw:' + e); }
  setTimeout(function () { once('timeout'); }, 1500);
}

/* ======================= 主流程 ======================= */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { md5: md5, decryptData: decryptData, encryptData: encryptData,
                     signQuery: signQuery, fixDeep: fixDeep };
}

(function () {
  const done = (typeof $done === 'function') ? $done : function () {};
  const req = (typeof $request !== 'undefined' && $request) ? $request : {};
  const hasResp = (typeof $response !== 'undefined' && $response && $response.body);
  const url = req.url || '';
  const log = (typeof console !== 'undefined' && console.log) ? console.log : function () {};

  /* ---------- 请求阶段：拦掉观看进度上报 ---------- */
  if (!hasResp) {
    if (/\/video\/video\/play-time/.test(url)) {
      // 短视频/长视频的播放进度上报：直接回成功，服务端收不到就不计数
      try {
        const fake = {
          code: 0, message: '操作成功', timestamp: Math.floor(Date.now() / 1000),
          traceID: 'dn154loon00000000000000000000',
          data: encryptData('{"success":true}'),
        };
        log('[dn154] 拦截 play-time 上报');
        done({ response: { status: 200, headers: { 'content-type': 'application/json' },
                           body: JSON.stringify(fake) } });
      } catch (e) { done({}); }
      return;
    }
    done({});
    return;
  }

  /* ---------- 响应阶段：解密 → 改写 → 加密 ---------- */
  let outer;
  try { outer = JSON.parse($response.body); } catch (e) { done({}); return; }
  if (!outer || typeof outer.data !== 'string' || !outer.data) { done({}); return; }

  let inner;
  try { inner = JSON.parse(decryptData(outer.data)); } catch (e) { done({}); return; }

  const touched = fixDeep(inner, 0);

  // join 特有：拿过 out 记录，供后面自动退房
  const isJoin = /\/api\/live\/room\/join/.test(url);
  const gotUrl = isJoin && inner && typeof inner.url === 'string' && inner.url.length > 0;

  let newBody = null;
  if (touched) {
    try {
      outer.data = encryptData(JSON.stringify(inner));
      newBody = JSON.stringify(outer);
    } catch (e) { newBody = null; }
  }

  function finish(extra) {
    if (extra) log('[dn154] ' + extra);
    done(newBody ? { body: newBody } : {});
  }

  if (gotUrl) {
    const m = url.match(/^(https?:\/\/[^\/]+)/);
    const origin = m ? m[1] : 'https://api12.htxapi.space';
    const hdr = req.headers || {};
    const dev = hdr['device-id'] || hdr['Device-Id'] || '';
    const auth = hdr['authorization'] || hdr['Authorization'] || '';
    log('[dn154] join 成功 → 自动退房 origin=' + origin);
    sendRoomOut(origin, dev, auth, function (r) { finish('out ' + r); });
    return;
  }
  finish(null);
})();
