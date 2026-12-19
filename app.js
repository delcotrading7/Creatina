const STORAGE_KEY = 'Creatinaaaa.calendar.v1';
const LEGACY_KEYS = ['creatine.calendar.v1', STORAGE_KEY];
const TABLE = 'creatine_days';
const LAST_USER_KEY = 'creatine.lastUser.v1';
const SUPABASE_SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';

const root = document.getElementById('calendar');
const prevBtn = document.getElementById('prev');
const nextBtn = document.getElementById('next');
const monthTitle = document.getElementById('monthTitle');
const monthCount = document.getElementById('yearLabel');
const accountPanel = document.getElementById('accountPanel');
const accountSummary = document.getElementById('accountSummary');
const syncStatus = document.getElementById('syncStatus');
const loginForm = document.getElementById('loginForm');
const loginButton = document.getElementById('loginButton');
const emailInput = document.getElementById('emailInput');
const accountView = document.getElementById('accountView');
const accountEmail = document.getElementById('accountEmail');
const logoutButton = document.getElementById('logoutButton');
const authMessage = document.getElementById('authMessage');
const exportBackupButton = document.getElementById('exportBackup');
const importBackupButton = document.getElementById('importBackup');
const backupFileInput = document.getElementById('backupFile');

let state = {};
let base = new Date();
base.setDate(1);
let client = null;
let currentUser = null;
let realtimeChannel = null;
let syncing = false;
let syncAgain = false;
let authConfigured = false;
let sdkLoading = false;

function iso(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isValidDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function normalizeState(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const normalized = {};
  for (const [date, status] of Object.entries(value)) {
    if (!isValidDateKey(date)) continue;
    if (status === 'taken' || status === 'yes') normalized[date] = 'taken';
    if (status === 'missed' || status === 'no') normalized[date] = 'missed';
  }
  return normalized;
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    showStatus(`No se pudieron leer los datos guardados en este dispositivo: ${error.message}`, 'error');
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    showStatus(`No se pudieron guardar los cambios en este dispositivo: ${error.message}`, 'error');
    throw error;
  }
}

function readLegacyState() {
  let legacy = {};
  for (const key of LEGACY_KEYS) {
    legacy = { ...legacy, ...normalizeState(readJson(key, {})) };
  }
  return legacy;
}

function cacheKey(userId) {
  return `creatine.cache.v2.${userId}`;
}

function pendingKey(userId) {
  return `creatine.pending.v1.${userId}`;
}

function migrationKey(userId) {
  return `creatine.migrated.v1.${userId}`;
}

function readPending(userId) {
  const value = readJson(pendingKey(userId), {});
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([date, status]) =>
    isValidDateKey(date) && (status === null || status === 'taken' || status === 'missed')
  ));
}

function showStatus(message, kind = '') {
  syncStatus.textContent = message;
  syncStatus.classList.toggle('is-offline', kind === 'offline');
  syncStatus.classList.toggle('is-error', kind === 'error');
}

// Con sesión iniciada, la cuenta queda reducida a una línea plegada bajo el calendario.
function setAccountCompact(compact) {
  if (accountPanel.classList.contains('is-compact') === compact) return;
  accountPanel.classList.toggle('is-compact', compact);
  accountPanel.open = !compact;
}

function render() {
  root.innerHTML = '';
  const year = base.getFullYear();
  const month = base.getMonth();
  monthTitle.textContent = base.toLocaleString('es-ES', { month: 'long', year: 'numeric' });

  for (const label of ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']) {
    const weekday = document.createElement('div');
    weekday.className = 'weekday';
    weekday.textContent = label;
    root.appendChild(weekday);
  }

  const firstDay = new Date(year, month, 1).getDay();
  const blanks = (firstDay === 0 ? 7 : firstDay) - 1;
  for (let index = 0; index < blanks; index += 1) {
    const blank = document.createElement('div');
    blank.className = 'day empty';
    root.appendChild(blank);
  }

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
  const takenCount = Object.keys(state).filter(date =>
    date.startsWith(monthPrefix) && state[date] === 'taken'
  ).length;
  monthCount.textContent = `${takenCount}/${daysInMonth} días`;

  const todayKey = iso(new Date());
  for (let day = 1; day <= daysInMonth; day += 1) {
    const key = iso(new Date(year, month, day));
    const button = document.createElement('button');
    button.className = 'day';
    button.type = 'button';
    button.dataset.date = key;
    button.textContent = String(day);
    button.setAttribute('aria-label', `${day} ${monthTitle.textContent}`);
    if (state[key] === 'taken') button.classList.add('taken');
    if (state[key] === 'missed') button.classList.add('missed');
    if (key === todayKey) button.classList.add('today');
    attachTouch(button);
    root.appendChild(button);
  }
}

function persistDate(date, status) {
  if (status === null) delete state[date];
  else state[date] = status;

  try {
    if (currentUser) {
      writeJson(cacheKey(currentUser.id), state);
      const pending = readPending(currentUser.id);
      pending[date] = status;
      writeJson(pendingKey(currentUser.id), pending);
    } else {
      writeJson(STORAGE_KEY, state);
    }
  } catch {
    render();
    return;
  }

  render();
  if (currentUser) {
    if (navigator.onLine) void synchronize();
    else showStatus('Sin conexión: los cambios quedan guardados aquí y se sincronizarán al reconectar.', 'offline');
  } else {
    showStatus('Inicia sesión con tu correo para sincronizar tus días entre dispositivos.');
  }
}

function toggleDate(date) {
  persistDate(date, state[date] === 'taken' ? null : 'taken');
}

function markMissed(date) {
  persistDate(date, 'missed');
}

function attachTouch(button) {
  let pressTimer = null;
  let moved = false;
  button.addEventListener('pointerdown', () => {
    moved = false;
    pressTimer = setTimeout(() => {
      markMissed(button.dataset.date);
      pressTimer = null;
    }, 600);
  });
  button.addEventListener('pointermove', () => {
    moved = true;
    if (pressTimer) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
  });
  button.addEventListener('pointerup', () => {
    if (!pressTimer) return;
    clearTimeout(pressTimer);
    pressTimer = null;
    if (!moved) toggleDate(button.dataset.date);
  });
  button.addEventListener('pointercancel', () => {
    if (pressTimer) clearTimeout(pressTimer);
    pressTimer = null;
  });
  button.addEventListener('focus', () => button.blur());
}

function changeMonth(delta) {
  base.setMonth(base.getMonth() + delta);
  render();
}

function applyRows(rows) {
  const cloudState = {};
  for (const row of rows) {
    if (isValidDateKey(row.day) && (row.status === 'taken' || row.status === 'missed')) {
      cloudState[row.day] = row.status;
    }
  }
  state = cloudState;
}

async function syncOnce(user) {
  const migration = migrationKey(user.id);
  if (localStorage.getItem(migration) !== '1') {
    const legacy = readLegacyState();
    const legacyRows = Object.entries(legacy).map(([day, status]) => ({
      user_id: user.id,
      day,
      status
    }));
    if (legacyRows.length) {
      const { error } = await client.from(TABLE).upsert(legacyRows, {
        onConflict: 'user_id,day',
        ignoreDuplicates: true
      });
      if (error) throw error;
    }
    localStorage.setItem(migration, '1');
  }

  const pending = readPending(user.id);
  const updates = Object.entries(pending).filter(([, status]) => status !== null);
  const removals = Object.keys(pending).filter(date => pending[date] === null);
  if (updates.length) {
    const rows = updates.map(([day, status]) => ({ user_id: user.id, day, status }));
    const { error } = await client.from(TABLE).upsert(rows, { onConflict: 'user_id,day' });
    if (error) throw error;
  }
  if (removals.length) {
    const { error } = await client.from(TABLE).delete()
      .eq('user_id', user.id)
      .in('day', removals);
    if (error) throw error;
  }

  const remaining = readPending(user.id);
  for (const [date, status] of Object.entries(pending)) {
    if (Object.prototype.hasOwnProperty.call(remaining, date) && remaining[date] === status) {
      delete remaining[date];
    }
  }
  writeJson(pendingKey(user.id), remaining);

  const { data, error } = await client.from(TABLE).select('day,status').order('day');
  if (error) throw error;
  if (currentUser?.id !== user.id) return;

  applyRows(data || []);
  for (const [date, status] of Object.entries(remaining)) {
    if (status === null) delete state[date];
    else state[date] = status;
  }
  writeJson(cacheKey(user.id), state);
  render();
}

async function synchronize() {
  if (!client || !currentUser) return;
  if (!navigator.onLine) {
    showStatus('Sin conexión: los cambios quedan guardados aquí y se sincronizarán al reconectar.', 'offline');
    return;
  }
  if (syncing) {
    syncAgain = true;
    return;
  }

  syncing = true;
  do {
    syncAgain = false;
    const user = currentUser;
    try {
      showStatus('Sincronizando…');
      await syncOnce(user);
      if (currentUser?.id === user.id) showStatus('Sincronizado');
    } catch (error) {
      if (currentUser?.id === user.id) {
        showStatus(`No se pudo sincronizar: ${error.message}`, 'error');
      }
    }
  } while (syncAgain && currentUser && navigator.onLine);
  syncing = false;
}

function stopRealtime() {
  if (!client || !realtimeChannel) return;
  void client.removeChannel(realtimeChannel);
  realtimeChannel = null;
}

function subscribeToChanges(user) {
  stopRealtime();
  realtimeChannel = client.channel(`creatine-days-${user.id}`)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: TABLE,
      filter: `user_id=eq.${user.id}`
    }, payload => {
      if (currentUser?.id !== user.id) return;
      const row = payload.new && payload.new.day ? payload.new : payload.old;
      if (!row?.day || !isValidDateKey(row.day)) return;

      const pending = readPending(user.id);
      if (Object.prototype.hasOwnProperty.call(pending, row.day)) return;
      if (payload.eventType === 'DELETE') delete state[row.day];
      else if (payload.new.status === 'taken' || payload.new.status === 'missed') {
        state[row.day] = payload.new.status;
      }
      writeJson(cacheKey(user.id), state);
      render();
    })
    .subscribe(status => {
      if (currentUser?.id !== user.id) return;
      if (status === 'SUBSCRIBED') showStatus('Sincronizado');
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        showStatus('No se pudo conectar la sincronización en tiempo real; se reintentará al volver la conexión.', 'error');
      }
    });
}

function showSignedOut() {
  stopRealtime();
  currentUser = null;
  localStorage.removeItem(LAST_USER_KEY);
  state = readLegacyState();
  setAccountCompact(false);
  loginForm.hidden = false;
  accountView.hidden = true;
  logoutButton.hidden = false;
  accountEmail.textContent = '';
  render();
}

async function activateUser(user) {
  if (currentUser?.id === user.id && currentUser.email) return;
  currentUser = user;
  localStorage.setItem(LAST_USER_KEY, user.id);
  setAccountCompact(true);
  loginForm.hidden = true;
  accountView.hidden = false;
  logoutButton.hidden = false;
  accountEmail.textContent = user.email || 'Sesión iniciada';
  const cached = readJson(cacheKey(user.id), null);
  state = cached ? normalizeState(cached) : readLegacyState();
  render();

  if (!navigator.onLine) {
    showStatus('Sin conexión: los cambios quedan guardados aquí y se sincronizarán al reconectar.', 'offline');
    return;
  }
  await synchronize();
  if (currentUser?.id === user.id) subscribeToChanges(user);
}

function configureAuth() {
  if (authConfigured) return;
  const config = window.CREATINE_CONFIG || {};
  const url = config.supabaseUrl || '';
  const key = config.supabaseAnonKey || '';
  const isPlaceholder = !url || !key || /TU_PROYECTO|PEGA_AQUI|YOUR_SUPABASE/i.test(`${url} ${key}`);
  if (isPlaceholder) {
    showStatus('Pega la URL y la clave anon/public en supabase-config.js para habilitar la sincronización.', 'error');
    return;
  }
  if (!window.supabase?.createClient) {
    showStatus('No se pudo cargar Supabase. Si no tienes internet, podrás seguir usando los datos guardados en este dispositivo.', 'offline');
    return;
  }

  client = window.supabase.createClient(url, key);
  authConfigured = true;
  client.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => {
      if (session?.user) {
        void activateUser(session.user).catch(error => showStatus(`Error de sesión: ${error.message}`, 'error'));
      } else {
        showSignedOut();
        showStatus('Inicia sesión con tu correo para sincronizar tus días entre dispositivos.');
      }
    }, 0);
  });

  client.auth.getSession().then(({ data, error }) => {
    if (error) throw error;
    if (data.session?.user) return activateUser(data.session.user);
    showStatus('Inicia sesión con tu correo para sincronizar tus días entre dispositivos.');
  }).catch(error => showStatus(`No se pudo comprobar la sesión: ${error.message}`, 'error'));
}

function downloadBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'creatina-respaldo-local.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  authMessage.textContent = 'Se descargó una copia de los días guardados en este dispositivo.';
}

function importBackup(value) {
  const imported = normalizeState(value);
  const additions = Object.entries(imported).filter(([date]) =>
    !Object.prototype.hasOwnProperty.call(state, date)
  );
  if (!additions.length) {
    authMessage.textContent = 'La copia no tiene días nuevos para importar.';
    return;
  }

  if (currentUser) {
    const pending = readPending(currentUser.id);
    for (const [date, status] of additions) {
      state[date] = status;
      pending[date] = status;
    }
    writeJson(cacheKey(currentUser.id), state);
    writeJson(pendingKey(currentUser.id), pending);
    if (navigator.onLine) void synchronize();
    else showStatus('Sin conexión: la copia quedó guardada y se sincronizará al reconectar.', 'offline');
  } else {
    state = { ...imported, ...state };
    writeJson(STORAGE_KEY, state);
  }
  render();
  authMessage.textContent = `Se importaron ${additions.length} días nuevos.`;
}

function loadOfflineAccountCache() {
  const config = window.CREATINE_CONFIG || {};
  const id = localStorage.getItem(LAST_USER_KEY);
  if (!id || !config.supabaseUrl || !config.supabaseAnonKey) return;
  currentUser = { id };
  state = normalizeState(readJson(cacheKey(id), {}));
  setAccountCompact(true);
  loginForm.hidden = true;
  accountView.hidden = false;
  logoutButton.hidden = true;
  accountEmail.textContent = 'Sesión guardada en este dispositivo';
  render();
  showStatus('Sin conexión: puedes seguir marcando días; se sincronizarán al reconectar.', 'offline');
}

function loadSupabaseSdk() {
  if (sdkLoading || window.supabase?.createClient) {
    configureAuth();
    return;
  }
  sdkLoading = true;
  const script = document.createElement('script');
  script.src = SUPABASE_SDK_URL;
  script.onload = () => {
    sdkLoading = false;
    configureAuth();
  };
  script.onerror = () => {
    sdkLoading = false;
    showStatus('No se pudo cargar Supabase. Comprueba tu conexión e inténtalo de nuevo.', 'error');
  };
  document.head.appendChild(script);
}

accountSummary.addEventListener('click', event => {
  if (!accountPanel.classList.contains('is-compact')) event.preventDefault();
});

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!client) {
    showStatus('Completa primero supabase-config.js con la URL y la clave anon/public.', 'error');
    return;
  }
  loginButton.disabled = true;
  authMessage.textContent = '';
  try {
    const { error } = await client.auth.signInWithOtp({
      email: emailInput.value.trim(),
      options: { emailRedirectTo: window.location.href.split('#')[0] }
    });
    if (error) throw error;
    authMessage.textContent = 'Te enviamos un enlace. Ábrelo en este mismo dispositivo para iniciar sesión.';
  } catch (error) {
    authMessage.textContent = `No se pudo enviar el enlace: ${error.message}`;
  } finally {
    loginButton.disabled = false;
  }
});

logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  try {
    const { error } = await client.auth.signOut();
    if (error) throw error;
    showSignedOut();
    showStatus('Sesión cerrada.');
  } catch (error) {
    showStatus(`No se pudo cerrar sesión: ${error.message}`, 'error');
  } finally {
    logoutButton.disabled = false;
  }
});

exportBackupButton.addEventListener('click', downloadBackup);
importBackupButton.addEventListener('click', () => backupFileInput.click());
backupFileInput.addEventListener('change', async () => {
  const file = backupFileInput.files?.[0];
  if (!file) return;
  try {
    importBackup(JSON.parse(await file.text()));
  } catch (error) {
    authMessage.textContent = `No se pudo importar la copia: ${error.message}`;
  } finally {
    backupFileInput.value = '';
  }
});

prevBtn.addEventListener('click', () => changeMonth(-1));
nextBtn.addEventListener('click', () => changeMonth(1));
document.addEventListener('keydown', event => {
  if (event.key === 'ArrowLeft') changeMonth(-1);
  if (event.key === 'ArrowRight') changeMonth(1);
});

window.addEventListener('offline', () => {
  showStatus('Sin conexión: los cambios quedan guardados aquí y se sincronizarán al reconectar.', 'offline');
});
window.addEventListener('online', () => {
  if (!client) loadSupabaseSdk();
  else if (currentUser) {
    const user = currentUser;
    void synchronize().then(() => {
      if (currentUser?.id === user.id) subscribeToChanges(user);
    });
  }
  else showStatus('Conexión recuperada. Inicia sesión para sincronizar entre dispositivos.');
});

if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(error => {
      showStatus(`No se pudo preparar el uso sin conexión: ${error.message}`, 'error');
    });
  });
}

state = readLegacyState();
render();
if (localStorage.getItem(LAST_USER_KEY)) {
  setAccountCompact(true);
  loginForm.hidden = true;
}
if (!window.supabase?.createClient) loadOfflineAccountCache();
configureAuth();
