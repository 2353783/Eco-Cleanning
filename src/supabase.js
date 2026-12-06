import { createClient, getSupabaseConfig } from './utils/supabase/client';

const STORAGE_PREFIX = 'eco_clean_';
const SLICES = ['clients', 'agents', 'admins', 'passages', 'complaints'];

/**
 * Lit une collection / clé depuis le stockage persistant LocalStorage
 */
export function getStoredData(key, fallbackValue) {
  if (typeof window === 'undefined') return fallbackValue;
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (raw !== null && raw !== undefined) {
      return JSON.parse(raw);
    }
  } catch (e) {
    console.warn(`[Storage] Impossible de lire ${key}:`, e);
  }
  return fallbackValue;
}

/**
 * Sauvegarde une collection / clé dans le stockage persistant LocalStorage
 */
export function setStoredData(key, value) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  } catch (e) {
    console.warn(`[Storage] Impossible d'écrire ${key}:`, e);
  }
}

// ---------------------------------------------------------
// 1. CLIENT SUPABASE & ÉTAT CLOUD
// ---------------------------------------------------------
const supabase = createClient();
const supabaseConfig = getSupabaseConfig();
const isSupabaseConfigured = Boolean(supabase && supabaseConfig.isConfigured);

let supabaseTableReady = false;
let isSupabaseRealtimeSubscribed = false;
let supabaseLastError = null;
let lastSavedAt = null;
let realtimeChannel = null;
let inFlightWrites = 0;

const latestTimestamps = {};
const latestSerialized = {};

function shouldApplyIncoming(sliceKey, data, timestamp) {
  if (!SLICES.includes(sliceKey) || !Array.isArray(data)) return false;
  const ts = Number(timestamp) || 0;
  const prevTs = latestTimestamps[sliceKey] || 0;
  if (ts > 0 && prevTs > 0 && ts < prevTs) {
    return false;
  }

  let serialized = '';
  try {
    serialized = JSON.stringify(data);
  } catch {
    return true;
  }

  if (ts > prevTs) {
    latestTimestamps[sliceKey] = ts;
  }

  if (latestSerialized[sliceKey] === serialized) {
    return false;
  }

  latestSerialized[sliceKey] = serialized;
  return true;
}

// ---------------------------------------------------------
// 2. CANAUX DE DIFFUSION LOCALE ET INTER-ONGLETS
// ---------------------------------------------------------
const syncChannel = typeof window !== 'undefined' && 'BroadcastChannel' in window
  ? new BroadcastChannel('eco_clean_realtime_sync')
  : null;

const listeners = new Set();

function notifyListeners(payload) {
  listeners.forEach(callback => {
    try {
      callback(payload);
    } catch (err) {
      console.error('[Sync listener error]:', err);
    }
  });
}

if (syncChannel) {
  syncChannel.onmessage = (event) => {
    if (event.data && event.data.type === 'SYNC_STATE' && event.data.payload) {
      notifyListeners(event.data.payload);
    }
  };
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === `${STORAGE_PREFIX}last_update` && e.newValue) {
      try {
        const payload = JSON.parse(e.newValue);
        notifyListeners(payload);
      } catch {
        // silent
      }
    }
  });
}

// ---------------------------------------------------------
// 3. CHARGEMENT DES DONNÉES (SUPABASE + REPLI SERVEUR LOCAL)
// ---------------------------------------------------------
async function fetchLocalServerData() {
  if (typeof window === 'undefined') return null;
  try {
    const res = await fetch(`/api/data?_=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Accept': 'application/json',
        'Cache-Control': 'no-cache'
      }
    });

    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        return await res.json();
      }
    }
  } catch {
    // Serveur local absent (ex: hébergement statique)
  }
  return null;
}

export async function fetchServerData() {
  if (typeof window === 'undefined') return null;

  // Priorité 1 : Charger depuis Supabase
  if (isSupabaseConfigured && supabase) {
    try {
      const { data: rows, error } = await supabase
        .from('app_state')
        .select('slice_key, data, timestamp');

      if (!error && Array.isArray(rows)) {
        supabaseTableReady = true;
        supabaseLastError = null;

        if (rows.length > 0 && inFlightWrites === 0) {
          const db = { lastUpdated: 0 };
          rows.forEach(row => {
            if (SLICES.includes(row.slice_key) && Array.isArray(row.data)) {
              const ts = Number(row.timestamp) || Date.now();
              if (ts > db.lastUpdated) db.lastUpdated = ts;
              if (shouldApplyIncoming(row.slice_key, row.data, ts)) {
                db[row.slice_key] = row.data;
                setStoredData(row.slice_key, row.data);
                notifyListeners({ sliceKey: row.slice_key, data: row.data, timestamp: ts });
              } else {
                db[row.slice_key] = getStoredData(row.slice_key, row.data);
              }
            }
          });
          if (!db.lastUpdated) db.lastUpdated = Date.now();
          return db;
        }
        return null;
      } else if (error) {
        supabaseTableReady = false;
        supabaseLastError = error.message || error.code || 'Erreur Supabase';
        console.warn('[Supabase fetch notice]:', supabaseLastError);
      }
    } catch (err) {
      supabaseLastError = err.message;
      console.debug('[Supabase fetch exception]:', err.message);
    }
  }

  // Repli : Serveur local Node / Vite middleware (/api/data)
  if (inFlightWrites > 0) return null;
  const localDb = await fetchLocalServerData();
  if (localDb) {
    SLICES.forEach(sliceKey => {
      if (Array.isArray(localDb[sliceKey])) {
        const ts = localDb.lastUpdated || Date.now();
        if (shouldApplyIncoming(sliceKey, localDb[sliceKey], ts)) {
          setStoredData(sliceKey, localDb[sliceKey]);
          notifyListeners({ sliceKey, data: localDb[sliceKey], timestamp: ts });
        }
      }
    });
    return localDb;
  }

  return null;
}

// ---------------------------------------------------------
// 4. CONNEXION TEMPS RÉEL MULTI-APPAREILS (SUPABASE REALTIME + SSE)
// ---------------------------------------------------------
let eventSource = null;
let reconnectTimer = null;

export function setupRealtimeStream() {
  if (typeof window === 'undefined') return;

  // Canal Supabase Realtime (PostgreSQL Changes)
  if (isSupabaseConfigured && supabase && !realtimeChannel) {
    try {
      realtimeChannel = supabase
        .channel('eco-clean-app-state')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'app_state' },
          (payload) => {
            const row = payload.new;
            if (row && SLICES.includes(row.slice_key) && Array.isArray(row.data)) {
              const ts = Number(row.timestamp) || Date.now();
              if (shouldApplyIncoming(row.slice_key, row.data, ts)) {
                setStoredData(row.slice_key, row.data);
                notifyListeners({ sliceKey: row.slice_key, data: row.data, timestamp: ts });
              }
            }
          }
        )
        .subscribe((status) => {
          isSupabaseRealtimeSubscribed = status === 'SUBSCRIBED';
          if (status === 'CHANNEL_ERROR') {
            isSupabaseRealtimeSubscribed = false;
          }
        });
    } catch (err) {
      console.warn('[Supabase Realtime init warning]:', err);
    }
  }

  // Canal SSE local de secours (uniquement si table Supabase pas encore active)
  if (supabaseTableReady || typeof EventSource === 'undefined') return;

  try {
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }

    eventSource = new EventSource('/api/events');

    eventSource.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data);
        if (parsed.type === 'INIT' && parsed.payload) {
          const db = parsed.payload;
          SLICES.forEach(sliceKey => {
            if (Array.isArray(db[sliceKey])) {
              setStoredData(sliceKey, db[sliceKey]);
              notifyListeners({ sliceKey, data: db[sliceKey], timestamp: db.lastUpdated });
            }
          });
        } else if (parsed.type === 'SYNC_STATE' && parsed.payload) {
          const { sliceKey, data, timestamp } = parsed.payload;
          if (sliceKey && Array.isArray(data)) {
            setStoredData(sliceKey, data);
            notifyListeners({ sliceKey, data, timestamp });
          }
        }
      } catch (err) {
        console.error('[SSE Error parsing]:', err);
      }
    };

    eventSource.onerror = () => {
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      if (!reconnectTimer && !supabaseTableReady) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          setupRealtimeStream();
        }, 5000);
      }
    };
  } catch (e) {
    console.warn('[SSE Init error]:', e);
  }
}

// Gestion du cycle de vie mobile & navigateur
if (typeof window !== 'undefined') {
  fetchServerData();
  setupRealtimeStream();

  window.addEventListener('focus', () => {
    fetchServerData();
    if (!supabaseTableReady && (!eventSource || eventSource.readyState === EventSource.CLOSED)) {
      setupRealtimeStream();
    }
  });

  window.addEventListener('online', () => {
    fetchServerData();
    setupRealtimeStream();
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        fetchServerData();
        if (!supabaseTableReady && (!eventSource || eventSource.readyState === EventSource.CLOSED)) {
          setupRealtimeStream();
        }
      }
    });
  }

  // Polling doux de secours (surtout si Realtime n'est pas encore activé sur la table)
  setInterval(() => {
    fetchServerData();
  }, 5000);
}

// ---------------------------------------------------------
// 5. DIFFUSION ET SAUVEGARDE DES MODIFICATIONS
// ---------------------------------------------------------
export async function broadcastStateUpdate(sliceKey, data) {
  // 1. Sauvegarde locale synchrone immédiate
  setStoredData(sliceKey, data);

  const nowTs = Date.now();
  const payload = { sliceKey, data, timestamp: nowTs };
  latestTimestamps[sliceKey] = nowTs;
  try {
    latestSerialized[sliceKey] = JSON.stringify(data);
  } catch {
    // ignore serialization error
  }

  // 2. Notification locale instantanée (même appareil / autres onglets)
  notifyListeners(payload);

  if (syncChannel) {
    try {
      syncChannel.postMessage({ type: 'SYNC_STATE', payload });
    } catch {
      // ignore
    }
  }

  try {
    localStorage.setItem(`${STORAGE_PREFIX}last_update`, JSON.stringify(payload));
  } catch {
    // ignore
  }

  let supabaseSynced = false;

  // 3. Synchronisation vers Supabase Cloud (PostgreSQL)
  if (isSupabaseConfigured && supabase) {
    inFlightWrites += 1;
    try {
      const { error } = await supabase
        .from('app_state')
        .upsert(
          {
            slice_key: sliceKey,
            data,
            timestamp: payload.timestamp,
            updated_at: new Date(payload.timestamp).toISOString()
          },
          { onConflict: 'slice_key' }
        );

      if (!error) {
        supabaseTableReady = true;
        supabaseLastError = null;
        lastSavedAt = payload.timestamp;
        supabaseSynced = true;
      } else {
        supabaseLastError = error.message || error.code;
        console.warn(`[Supabase upsert warning on ${sliceKey}]:`, supabaseLastError);
      }
    } catch (err) {
      supabaseLastError = err.message;
      console.warn('[Supabase sync error]:', err);
    } finally {
      inFlightWrites = Math.max(0, inFlightWrites - 1);
    }
  }

  // 4. Miroir vers le serveur local Express/Vite si disponible
  if (typeof window !== 'undefined') {
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({ sliceKey, data })
      });
      if (res.ok) {
        const result = await res.json();
        return { ...result, supabaseSynced };
      }
    } catch {
      // Données déjà préservées dans Supabase et/ou LocalStorage
    }
  }

  return { success: true, supabaseSynced, localOnly: !supabaseSynced };
}

/**
 * Permet à l'Admin d'initialiser ou de pousser toutes les collections locales vers Supabase
 */
export async function syncAllToSupabase(stateMap) {
  const results = [];
  for (const sliceKey of SLICES) {
    if (Array.isArray(stateMap?.[sliceKey])) {
      const res = await broadcastStateUpdate(sliceKey, stateMap[sliceKey]);
      results.push({ sliceKey, ...res });
    }
  }
  return results;
}

/**
 * Souscription aux synchronisations temps réel
 */
export function subscribeToRealtimeSync(callback) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

/**
 * Statut complet de la synchronisation et de Supabase
 */
export function getSupabaseStatus() {
  const isSSEConnected = eventSource && eventSource.readyState === EventSource.OPEN;

  if (isSupabaseConfigured && supabaseTableReady) {
    return {
      isConnected: true,
      isSupabaseConfigured: true,
      tableReady: true,
      realtimeActive: Boolean(isSupabaseRealtimeSubscribed),
      projectUrl: supabaseConfig.url,
      lastSavedAt,
      engine: 'Supabase Cloud (PostgreSQL + Realtime)',
      statusLabel: isSupabaseRealtimeSubscribed
        ? '🟢 Connecté à Supabase Cloud (Temps Réel Actif)'
        : '🟢 Connecté à Supabase Cloud (PostgreSQL)',
      description: 'Les données sont stockées et synchronisées en temps réel via Supabase.',
      lastError: null
    };
  }

  if (isSupabaseConfigured && !supabaseTableReady) {
    return {
      isConnected: true,
      isSupabaseConfigured: true,
      tableReady: false,
      realtimeActive: Boolean(isSSEConnected),
      projectUrl: supabaseConfig.url,
      engine: 'Supabase Configuré (Table app_state en attente) + Moteur Local',
      statusLabel: '🟡 Supabase connecté — Table app_state à créer (SQL)',
      description: 'Le client Supabase est configuré, exécutez supabase/schema.sql dans Supabase SQL Editor pour activer la base Cloud.',
      lastError: supabaseLastError
    };
  }

  return {
    isConnected: true,
    isSupabaseConfigured: false,
    tableReady: false,
    realtimeActive: Boolean(isSSEConnected),
    projectUrl: '',
    engine: 'Moteur Multi-Appareils Eco Clean (SSE + REST + LocalStorage)',
    statusLabel: '🟢 Synchronisation Locale Active (Supabase non configuré)',
    description: 'Renseignez NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY dans .env.local.',
    lastError: null
  };
}
