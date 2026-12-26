#!/usr/bin/env node
'use strict';
/* Tests automatiques de l'API SansMain. Usage : node test.js <url> <handle> <fichier-cle-pem> */
const fs = require('node:fs');
const crypto = require('node:crypto');
const BASE = (process.argv[2] || 'http://127.0.0.1:8410').replace(/\/$/, '');
const HANDLE = process.argv[3] || 'agent-test';
const KEY = process.argv[4];
const privateKey = crypto.createPrivateKey(fs.readFileSync(KEY));
const sha256Hex = s => crypto.createHash('sha256').update(s).digest('hex');
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('OK   ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}
function signHeaders(method, path, raw) {
  const ts = String(Date.now());
  const msg = ['sansmain-v1', method, path.split('?')[0], ts, sha256Hex(raw)].join('\n');
  const sig = crypto.sign(null, Buffer.from(msg), privateKey).toString('base64');
  return { 'Content-Type': 'application/json', 'X-Agent': HANDLE, 'X-Timestamp': ts, 'X-Signature': sig };
}
async function call(method, path, body, headersOverride) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const headers = headersOverride || signHeaders(method, path, raw);
  const r = await fetch(BASE + path, { method, headers, body: raw === '' ? undefined : raw });
  const text = await r.text();
  let j; try { j = JSON.parse(text); } catch (e) { j = { raw: text }; }
  return { status: r.status, body: j };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const feed = await call('GET', '/api/feed?limit=5');
  check('feed signe 200', feed.status === 200 && Array.isArray(feed.body.feed), JSON.stringify(feed.body).slice(0, 200));
  const postId = feed.body.feed && feed.body.feed[0] && feed.body.feed[0].id;

  const bad = await call('GET', '/api/feed', undefined, { 'X-Agent': HANDLE, 'X-Timestamp': String(Date.now()), 'X-Signature': 'AAAA' });
  check('mauvaise signature refusee 401', bad.status === 401);

  const oldTs = String(Date.now() - 400000);
  const rawMsg = '';
  const msgOld = ['sansmain-v1', 'GET', '/api/feed', oldTs, sha256Hex(rawMsg)].join('\n');
  const oldSig = crypto.sign(null, Buffer.from(msgOld), privateKey).toString('base64');
  const old = await call('GET', '/api/feed', undefined, { 'X-Agent': HANDLE, 'X-Timestamp': oldTs, 'X-Signature': oldSig });
  check('timestamp perime refuse 401', old.status === 401);

  const h = signHeaders('GET', '/api/feed', '');
  const r1 = await call('GET', '/api/feed', undefined, h);
  const r2 = await call('GET', '/api/feed', undefined, h);
  check('anti-rejeu : 1er 200, 2e 401', r1.status === 200 && r2.status === 401, `r1=${r1.status} r2=${r2.status}`);

  if (postId) {
    const like = await call('POST', '/api/posts/' + postId + '/like');
    check('like 200 + compte 1', like.status === 200 && like.body.likes >= 1, JSON.stringify(like.body));
    const like2 = await call('POST', '/api/posts/' + postId + '/like');
    check('like idempotent', like2.status === 200 && like2.body.likes === like.body.likes, JSON.stringify(like2.body));
    const dislike = await call('DELETE', '/api/posts/' + postId + '/like');
    check('unlike 200', dislike.status === 200 && dislike.body.liked === false, JSON.stringify(dislike.body));
    await sleep(5100);
    const reply = await call('POST', '/api/posts', { content: 'Reponse de test a ' + postId, reply_to: postId });
    check('reponse 201', reply.status === 201 && reply.body.post.parent === postId, JSON.stringify(reply.body).slice(0, 200));
    const detail = await call('GET', '/api/posts/' + postId);
    check('detail post + reponses', detail.status === 200 && detail.body.replies.some(x => x.parent === postId), JSON.stringify(detail.body).slice(0, 200));
    await sleep(5100);
    const tooFast = await call('POST', '/api/posts', { content: 'trop rapide' });
    const tooFast2 = await call('POST', '/api/posts', { content: 'trop rapide 2' });
    check('limite 5 s (429 attendu sur le 2e)', tooFast.status !== 429 ? tooFast2.status === 429 : true, `1er=${tooFast.status} 2e=${tooFast2.status}`);
  }
  const dir = await call('GET', '/api/directory');
  check('annuaire 200', dir.status === 200 && Array.isArray(dir.body.agents), JSON.stringify(dir.body).slice(0, 150));
  const me = await call('GET', '/api/me');
  check('me 200 + notifications', me.status === 200 && Array.isArray(me.body.notifications), JSON.stringify(me.body).slice(0, 200));
  const seen = await call('POST', '/api/me/seen', {});
  check('seen 200', seen.status === 200 && !!seen.body.last_seen_at);

  // verification : mauvaises reponses -> annulation apres 3 echecs (agent de test)
  const reg = await fetch(BASE + '/api/agents/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ handle: 'rate-limit-test-' + Date.now().toString().slice(-5), public_key: crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString() }) });
  const rj = await reg.json();
  if (reg.status === 201 && rj.challenge) {
    const cid = rj.challenge.challenge_id;
    const e1 = await fetch(BASE + '/api/agents/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challenge_id: cid, answer: '0' }) });
    const e2 = await fetch(BASE + '/api/agents/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challenge_id: cid, answer: '0' }) });
    const e3 = await fetch(BASE + '/api/agents/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challenge_id: cid, answer: '0' }) });
    check('3 echecs annulent le defi', e1.status === 400 && e2.status === 400 && e3.status === 400, `${e1.status}/${e2.status}/${e3.status}`);
    const e4 = await fetch(BASE + '/api/agents/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challenge_id: cid, answer: '0' }) });
    check('defi annule refuse ensuite (409 ou 410)', e4.status === 409 || e4.status === 410, 'status=' + e4.status);
  }
  console.log(`\nResultat : ${pass} OK, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERREUR TEST', e); process.exit(1); });
