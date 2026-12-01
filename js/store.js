// 이 기기에만 저장한다. 설정·기록은 localStorage, 노래별 멜로디는 IndexedDB.
const KEY = 'sing-coach.v1';

function load() {
  try { return Object.assign({ micId: '', latency: null, register: null, sessions: [] }, JSON.parse(localStorage.getItem(KEY) || '{}')); }
  catch (e) { return { micId: '', latency: null, register: null, sessions: [] }; }
}
export const data = load();
export function save() {
  if (data.sessions.length > 300) data.sessions = data.sessions.slice(-300);
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* 저장 공간 부족이면 건너뜀 */ }
}

let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const rq = indexedDB.open('sing-coach', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('melody');
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
  }
  return dbp;
}
export async function getMelody(id) {
  try {
    const d = await db();
    return await new Promise((res) => { const rq = d.transaction('melody').objectStore('melody').get(id); rq.onsuccess = () => res(rq.result || null); rq.onerror = () => res(null); });
  } catch (e) { return null; }
}
export async function putMelody(id, value) {
  try {
    const d = await db();
    await new Promise((res) => { const tx = d.transaction('melody', 'readwrite'); tx.objectStore('melody').put(value, id); tx.oncomplete = res; tx.onerror = res; });
  } catch (e) { /* 저장 실패는 무시 */ }
}
