// 팀 업무 보드 서버 (Railway용)
// - 보드 화면(public/index.html) 제공
// - 업무 데이터를 JSON 파일에 저장 (DATA_DIR, Railway 볼륨 권장)
// - 변경 사항을 접속한 모든 사람에게 실시간 전송 (Server-Sent Events)
// - 새 업무가 등록되면 즉시 텔레그램 알림
// 외부 라이브러리 없이 Node.js 18 이상만 있으면 동작합니다.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'tasks.json');
const SEED_FILE = path.join(__dirname, 'seed.json');
const PAGE_FILE = path.join(__dirname, 'public', 'index.html');
const ADMIN_FILE = path.join(__dirname, 'public', 'admin.html');
const TG_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
const TG_CHAT = (process.env.TELEGRAM_CHAT_ID || '').trim();
const PASSWORD = process.env.BOARD_PASSWORD || '';
const PUBLIC_URL = process.env.PUBLIC_URL ||
  (process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : '');
const PRI = ['P0 긴급', 'P1 높음', 'P2 보통', 'P3 낮음'];
const STATUSES = ['todo', 'doing', 'done'];

/* ---------- 저장소 ---------- */
let tasks = [];
function load() {
  try {
    tasks = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    console.log(`업무 ${tasks.length}건을 불러왔습니다 (${DATA_FILE})`);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    try { tasks = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')); } catch { tasks = []; }
    persist();
    console.log(`저장된 데이터가 없어 시작 데이터 ${tasks.length}건으로 시작합니다`);
  }
}
function persist() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(tasks));
  fs.renameSync(tmp, DATA_FILE);
}

/* ---------- 입력 검사: 알려진 필드만, 길이 제한 ---------- */
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
function cleanLog(v) {
  if (!Array.isArray(v)) return undefined;
  return v.slice(0, 12).filter(e => e && typeof e === 'object').map(e => {
    const o = { a: str(e.a, 20) || 'edit', by: str(e.by, 40) || null, at: num(e.at, 0, 1e15) || Date.now() };
    if (e.v !== undefined) o.v = typeof e.v === 'number' ? e.v : str(String(e.v), 20);
    return o;
  });
}
function clean(body) {
  const o = {};
  const set = (k, v) => { if (v !== undefined) o[k] = v; };
  if (!body || typeof body !== 'object') return o;
  set('title', str(body.title, 120));
  set('desc', str(body.desc, 2000));
  if (Number.isInteger(body.pri) && body.pri >= 0 && body.pri <= 3) o.pri = body.pri;
  if (STATUSES.includes(body.status)) o.status = body.status;
  set('tag', str(body.tag, 20));
  if (body.owner === null) o.owner = null; else set('owner', str(body.owner, 40) || undefined);
  set('progress', num(body.progress, 0, 100));
  set('note', str(body.note, 200));
  set('rank', num(body.rank, -1e9, 1e9));
  set('log', cleanLog(body.log));
  set('createdBy', str(body.createdBy, 40));
  return o;
}

/* ---------- 실시간 전송 ---------- */
const clients = new Set();
function broadcast() {
  const msg = `event: tasks\ndata: ${JSON.stringify(tasks)}\n\n`;
  for (const res of clients) res.write(msg);
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000).unref();

/* ---------- 텔레그램 ---------- */
async function tg(method, payload) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const j = await r.json().catch(() => ({}));
    return j.ok ? { ok: true, result: j.result } : { ok: false, error: j.description || `HTTP ${r.status}` };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// 연동 점검: 단계별 결과를 사람이 읽을 수 있게 돌려줍니다. 토큰 값은 절대 내보내지 않습니다.
let lastTest = 0;
async function telegramCheck() {
  const steps = [];
  const add = (name, ok, detail) => steps.push({ 단계: name, 결과: ok ? '성공' : '실패', 내용: detail });
  add('봇 토큰 환경 변수 (TELEGRAM_BOT_TOKEN)', !!TG_TOKEN,
    TG_TOKEN ? `들어 있음 (${TG_TOKEN.length}자, 형식 ${/^\d+:[\w-]{30,}$/.test(TG_TOKEN) ? '정상' : '이상함: 숫자:영문 형태여야 함'})` : '없음. Railway Variables에 정확히 이 이름으로 넣어 주세요');
  add('채팅 ID 환경 변수 (TELEGRAM_CHAT_ID)', !!TG_CHAT,
    TG_CHAT ? `들어 있음 (${TG_CHAT})${/^-?\d+$/.test(TG_CHAT) ? '' : ' 숫자가 아님: 확인 필요'}` : '없음. Railway Variables에 정확히 이 이름으로 넣어 주세요');
  if (!TG_TOKEN || !TG_CHAT) return { 성공: false, steps };
  const me = await tg('getMe');
  add('봇 토큰 확인 (getMe)', me.ok, me.ok ? `봇 @${me.result.username}` : `${me.error} (Unauthorized면 토큰이 틀림)`);
  if (!me.ok) return { 성공: false, steps };
  const sent = await tg('sendMessage', {
    chat_id: TG_CHAT,
    text: `[테스트] 팀 업무 보드와 텔레그램이 연결됐습니다.\n${new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}`,
  });
  add('테스트 메시지 보내기', sent.ok, sent.ok ? '보냄. 텔레그램을 확인하세요' :
    `${sent.error} (chat not found면 채팅 ID가 틀렸거나 봇에게 먼저 /start를 보내지 않은 것)`);
  return { 성공: sent.ok, steps };
}

async function notifyNewTask(t) {
  if (!TG_TOKEN || !TG_CHAT) {
    console.log('TELEGRAM_BOT_TOKEN 또는 TELEGRAM_CHAT_ID가 없어 알림을 건너뜁니다');
    return;
  }
  const lines = [`[새 업무] ${t.title}`, `우선순위: ${PRI[t.pri] || '-'}`];
  if (t.tag) lines.push(`분야: ${t.tag}`);
  if (t.createdBy) lines.push(`등록: ${t.createdBy}`);
  if (t.desc) lines.push('', t.desc.length > 300 ? t.desc.slice(0, 300) + '…' : t.desc);
  if (PUBLIC_URL) lines.push('', `보드에서 보기: ${PUBLIC_URL}`);
  const r = await tg('sendMessage', { chat_id: TG_CHAT, text: lines.join('\n'), disable_web_page_preview: true });
  if (r.ok) console.log('텔레그램 알림 보냄:', t.title);
  else console.error('텔레그램 알림 실패:', r.error);
}

/* ---------- HTTP ---------- */
function send(res, code, body, headers = {}) {
  const isObj = body !== undefined && typeof body !== 'string';
  res.writeHead(code, { 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 64 * 1024) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}
function authorized(req) {
  if (!PASSWORD) return true;
  const m = /^Basic (.+)$/.exec(req.headers.authorization || '');
  if (!m) return false;
  const pass = Buffer.from(m[1], 'base64').toString('utf8').split(':').slice(1).join(':');
  const a = crypto.createHash('sha256').update(pass).digest();
  const b = crypto.createHash('sha256').update(PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (p === '/healthz') return send(res, 200, 'ok');
  if (!authorized(req)) return send(res, 401, '팀 비밀번호가 필요합니다', { 'WWW-Authenticate': 'Basic realm="team-board", charset="UTF-8"' });

  try {
    if (req.method === 'GET' && p === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      return fs.createReadStream(PAGE_FILE).pipe(res);
    }
    if (req.method === 'GET' && p === '/api/tasks') return send(res, 200, tasks);
    if (req.method === 'GET' && p === '/admin') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      return fs.createReadStream(ADMIN_FILE).pipe(res);
    }
    if (req.method === 'POST' && p === '/api/admin/telegram-test') {
      if (Date.now() - lastTest < 10000) return send(res, 429, { 안내: '10초 뒤에 다시 시도해 주세요' });
      lastTest = Date.now();
      const r = await telegramCheck();
      console.log('텔레그램 점검:', JSON.stringify(r));
      return send(res, 200, r);
    }
    if (req.method === 'GET' && p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(`event: tasks\ndata: ${JSON.stringify(tasks)}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (req.method === 'POST' && p === '/api/tasks') {
      const d = clean(await readBody(req));
      if (!d.title) return send(res, 400, { error: '업무 이름이 필요합니다' });
      const t = {
        id: crypto.randomUUID(), pri: 2, status: 'todo', tag: '', owner: null, progress: 0, note: '', desc: '',
        rank: Date.now() / 1e10, log: [], ...d, created: Date.now(),
      };
      tasks.push(t); persist(); broadcast();
      notifyNewTask(t);
      return send(res, 201, t);
    }
    const m = /^\/api\/tasks\/([\w-]{1,64})(\/claim)?$/.exec(p);
    if (m) {
      const t = tasks.find(x => x.id === m[1]);
      if (!t) return send(res, 404, { error: '업무를 찾을 수 없어요' });
      if (req.method === 'POST' && m[2]) {
        const by = str((await readBody(req)).by, 40);
        if (!by) return send(res, 400, { error: '이름이 필요합니다' });
        if (t.owner && t.owner !== by) return send(res, 409, { error: `이미 ${t.owner}님이 가져갔어요` });
        Object.assign(t, { owner: by, status: 'doing', log: [{ a: 'claim', by, at: Date.now() }, ...(t.log || [])].slice(0, 12) });
        persist(); broadcast();
        return send(res, 200, t);
      }
      if (req.method === 'PATCH' && !m[2]) {
        Object.assign(t, clean(await readBody(req)));
        persist(); broadcast();
        return send(res, 200, t);
      }
      if (req.method === 'DELETE' && !m[2]) {
        tasks = tasks.filter(x => x !== t); persist(); broadcast();
        return send(res, 204, '');
      }
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 400, { error: e.message });
  }
});

load();
server.listen(PORT, () => {
  console.log(`팀 업무 보드 실행 중: 포트 ${PORT}`);
  console.log(`텔레그램 알림: ${TG_TOKEN && TG_CHAT ? '켜짐' : '꺼짐 (환경 변수 없음)'}`);
  console.log(`팀 비밀번호: ${PASSWORD ? '켜짐' : '꺼짐'}`);
  if (TG_TOKEN) tg('getMe').then(r => console.log(r.ok ? `텔레그램 봇 확인: @${r.result.username}` : `텔레그램 봇 토큰 오류: ${r.error}`));
});
