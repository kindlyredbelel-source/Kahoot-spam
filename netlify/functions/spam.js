const WebSocket = require('ws');

exports.handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method not allowed' }) };

  let body;
  try { body = JSON.parse(event.body  '{}'); }
  catch(e) { return { statusCode: 400, headers, body: JSON.stringify({ error: 'Bad JSON' }) }; }

  const pin = String(body.pin  '').trim();
  const count = Math.min(parseInt(body.count, 10)  10, 200);
  const baseNick = String(body.nick  'Bot').slice(0, 12);

  if (!/^\d{6,10}$/.test(pin)) return { statusCode: 400, headers, body: JSON.stringify({ error: 'Invalid PIN' }) };

  const joinOne = (name) => new Promise((resolve) => {
    let done = false;
    const finish = (ok, reason) => { if (done) return; done = true; resolve({ name, ok, reason }); };
    let ws;
    try {
      ws = new WebSocket('wss://kahoot.it/cometd/' + pin + '/' + Math.random().toString(36).slice(2, 10), {
        headers: {
          'Origin': 'https://kahoot.it',
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15'
        },
        handshakeTimeout: 8000
      });
    } catch(e) { return finish(false, 'ws_init'); }

    const timer = setTimeout(() => { try { ws.close(); } catch(e){} finish(false, 'timeout'); }, 10000);

    ws.on('open', () => {
      try { ws.send(JSON.stringify([{ channel: '/meta/handshake', version: '1.0', minimumVersion: '0.9', supportedConnectionTypes: ['websocket'], id: '1' }])); }
      catch(e) { finish(false, 'send_handshake'); }
    });

    ws.on('message', (raw) => {
      let data; try { data = JSON.parse(raw.toString()); } catch(e) { return; }
      const msg = Array.isArray(data) ? data[0] : data; if (!msg) return;
      if (msg.channel === '/meta/handshake' && msg.successful) {
        try {
          ws.send(JSON.stringify([{
            channel: '/service/controller',
            data: { type: 'login', gameid: pin, host: 'kahoot.it', name: name,
              content: JSON.stringify({ device: { userAgent: 'iPhone', screen: { width: 390, height: 844 } } }) },
            id: '2'
          }]));
        } catch(e) { finish(false, 'send_join'); }
      }
      if (msg.channel === '/service/controller' && msg.data && msg.data.type === 'loginResponse') {
        clearTimeout(timer); try { ws.close(); } catch(e){}
        finish(!msg.data.error, msg.data.error ? String(msg.data.error) : 'joined');
      }
    });

    ws.on('error', () => { clearTimeout(timer); finish(false, 'ws_error'); });
    ws.on('close', () => { clearTimeout(timer); finish(false, 'closed'); });
  });

  const results = [];
  const batchSize = 10;
  for (let i = 0; i < count; i += batchSize) {
    const batch = [];
    for (let j = i; j < Math.min(i + batchSize, count); j++) batch.push(joinOne(baseNick + (j + 1)));
    results.push(...await Promise.all(batch));
    await new Promise(r => setTimeout(r, 400));
  }
  const joined = results.filter(r => r.ok).length;
  return { statusCode: 200, headers, body: JSON.stringify({ pin, requested: count, joined, failed: count - joined, results }) };
};
