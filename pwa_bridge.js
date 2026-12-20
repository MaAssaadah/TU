(function () {
  const GAS_API_URL = 'https://script.google.com/macros/s/AKfycbzs9nnNa7VAzcdyXPOE371RxunrR94j6titFQOlEvIJeVJSutiuZlVg3aycI5J8KBrDNA/exec';
  const GAS_API_KEY = 'GANTI_DENGAN_KUNCI_RAHASIA_ANDA';

  const DATA_KEY = 'simtu_data_cache_v4';
  const QUEUE_KEY = 'simtu_queue_v4';

  const MUTATIONS = new Set([
    'saveSettings', 'tambahTransaksi', 'editTransaksi', 'hapusTransaksi',
    'tambahSurat', 'simpanSiswa', 'simpanUser'
  ]);

  function getQueue() {
    try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch (_) { return []; }
  }
  function setQueue(q) {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  }
  function saveData(data) {
    try { localStorage.setItem(DATA_KEY, JSON.stringify(data)); } catch (_) {}
  }
  function loadData() {
    try { return JSON.parse(localStorage.getItem(DATA_KEY) || 'null'); } catch (_) { return null; }
  }

  function callJsonp(action, data) {
    return new Promise((resolve, reject) => {
      const cbName = '__simtu_cb_' + Date.now() + '_' + Math.floor(Math.random() * 1e6);
      const script = document.createElement('script');
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('Timeout JSONP ke Apps Script.'));
      }, 15000);

      function cleanup() {
        clearTimeout(timer);
        delete window[cbName];
        if (script.parentNode) script.parentNode.removeChild(script);
      }

      window[cbName] = function (json) {
        cleanup();
        if (!json || !json.ok) {
          reject(new Error((json && json.error) || 'Permintaan API gagal.'));
          return;
        }
        if (action === 'getAppData' && json.data) saveData(json.data);
        resolve(json.data);
      };

      const params = new URLSearchParams({
        apiKey: GAS_API_KEY,
        action,
        payload: JSON.stringify(data || {}),
        callback: cbName
      });
      script.src = GAS_API_URL + '?' + params.toString();
      script.onerror = () => {
        cleanup();
        reject(new Error('Gagal memuat JSONP dari Apps Script.'));
      };
      document.body.appendChild(script);
    });
  }

  async function callApi(action, data) {
    try {
      const res = await fetch(GAS_API_URL, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ apiKey: GAS_API_KEY, action, data: data || {} })
      });
      const text = await res.text();
      const json = JSON.parse(text);
      if (!json.ok) throw new Error(json.error || 'Permintaan API gagal.');
      if (action === 'getAppData' && json.data) saveData(json.data);
      return json.data;
    } catch (_) {
      // Fallback kebal CORS untuk baca/login maupun mutasi jika POST diblokir browser
      return callJsonp(action, data);
    }
  }

  async function syncQueue() {
    if (!navigator.onLine) return;
    const q = getQueue();
    if (!q.length) return;
    const sisa = [];
    for (const item of q) {
      try { await callApi(item.action, item.data); } catch (_) { sisa.push(item); }
    }
    setQueue(sisa);
    if (!sisa.length) {
      try { await callApi('getAppData', {}); } catch (_) {}
      window.dispatchEvent(new Event('simtu:synced'));
    }
  }

  function createRunner() {
    let onOk = null;
    let onErr = null;
    const proxy = new Proxy({}, {
      get(_, action) {
        return function (...args) {
          const map = {
            loginUser: () => ({ username: args[0], password: args[1] }),
            getAppData: () => ({}),
            saveSettings: () => ({ settings: args[0], actor: args[1] }),
            tambahTransaksi: () => ({ trx: args[0], actor: args[1] }),
            editTransaksi: () => ({ trx: args[0], actor: args[1] }),
            hapusTransaksi: () => ({ id: args[0], petugas: args[1] }),
            tambahSurat: () => ({ surat: args[0], actor: args[1] }),
            simpanSiswa: () => ({ student: args[0], actor: args[1] }),
            simpanUser: () => ({ user: args[0], actor: args[1] })
          };
          const payload = (map[action] || (() => args[0] || {}))();

          (async () => {
            try {
              if (navigator.onLine) {
                await syncQueue();
                const out = await callApi(action, payload);
                if (onOk) onOk(out);
                return;
              }
              if (action === 'getAppData') {
                const cached = loadData();
                if (cached) { if (onOk) onOk(cached); return; }
              }
              if (MUTATIONS.has(action)) {
                const q = getQueue();
                q.push({ action, data: payload });
                setQueue(q);
                if (onOk) onOk({ queuedOffline: true, queueCount: q.length });
                return;
              }
              throw new Error('Perangkat sedang offline.');
            } catch (err) {
              if (action === 'getAppData') {
                const cached = loadData();
                if (cached && onOk) { onOk(cached); return; }
              }
              if (onErr) onErr(err);
            }
          })();
        };
      }
    });
    proxy.withSuccessHandler = cb => { onOk = cb; return proxy; };
    proxy.withFailureHandler = cb => { onErr = cb; return proxy; };
    return proxy;
  }

  window.google = window.google || {};
  window.google.script = window.google.script || {};
  Object.defineProperty(window.google.script, 'run', { configurable: true, get: createRunner });

  window.SIMTU_PWA = {
    syncQueue,
    getQueueCount: () => getQueue().length,
    getCachedData: loadData,
    saveCachedData: saveData
  };

  window.addEventListener('online', syncQueue);
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();
