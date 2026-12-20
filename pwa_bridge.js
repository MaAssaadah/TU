/**
 * PWA Bridge untuk SIM TU & Bendahara (Tanpa API Key)
 * Ganti GAS_API_URL dengan link Web App Google Apps Script Anda yang berakhiran /exec
 */
const GAS_API_URL = 'https://script.google.com/macros/s/AKfycbzs9nnNa7VAzcdyXPOE371RxunrR94j6titFQOlEvIJeVJSutiuZlVg3aycI5J8KBrDNA/exec';
const CACHE_DB_KEY = 'simtu_pwa_cached_db';
const QUEUE_KEY = 'simtu_pwa_offline_queue';

// Panggil API Google Apps Script via fetch
async function callGasApi(action, args = []) {
  const res = await fetch(GAS_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // hindari preflight CORS di GAS
    body: JSON.stringify({ action, args })
  });
  return await res.json();
}

// Simpan & baca cache lokal untuk mode offline
function saveLocalCache(data) {
  try { localStorage.setItem(CACHE_DB_KEY, JSON.stringify(data)); } catch (e) {}
}
function loadLocalCache() {
  try { return JSON.parse(localStorage.getItem(CACHE_DB_KEY) || 'null'); } catch (e) { return null; }
}

// Antrean transaksi/surat saat offline
function addToOfflineQueue(action, args) {
  try {
    const q = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
    q.push({ action, args, time: new Date().toISOString() });
    localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  } catch (e) {}
}

// Sinkronisasi otomatis saat kembali online
async function syncOfflineQueue() {
  if (!navigator.onLine) return;
  let q = [];
  try { q = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch (e) {}
  if (!q.length) return;

  const remaining = [];
  for (const item of q) {
    try {
      const res = await callGasApi(item.action, item.args);
      if (!res || !res.success) remaining.push(item);
    } catch (e) {
      remaining.push(item);
    }
  }
  localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  if (remaining.length === 0 && typeof showToast === 'function') {
    showToast('Semua data offline berhasil disinkronkan ke Google Sheets!', 'success');
    if (typeof refreshData === 'function') refreshData();
  }
}

// Registrasi Service Worker PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Dengarkan perubahan status internet
window.addEventListener('online', () => {
  if (typeof showToast === 'function') showToast('Koneksi kembali online! Menyinkronkan data...', 'info');
  syncOfflineQueue();
});
window.addEventListener('offline', () => {
  if (typeof showToast === 'function') showToast('Mode Offline aktif. Data tetap tersimpan di perangkat.', 'info');
});
