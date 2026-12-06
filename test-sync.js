import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { BOUQUETS } from './src/data/mockData.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadEnvLocal() {
  const envPath = path.resolve(__dirname, '.env.local');
  if (!fs.existsSync(envPath)) return {};
  const env = {};
  const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx > 0) {
      env[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
    }
  }
  return env;
}

console.log('====================================================');
console.log(' ECO CLEAN RDC - DIAGNOSTIC SYNCHRONISATION & SUPABASE');
console.log('====================================================\n');

// 1. Vérification des Bouquets
console.log('--- 1. Vérification des Bouquets & Passages ---');
const petit = BOUQUETS.find(b => b.id === 'petit');
const moyen = BOUQUETS.find(b => b.id === 'moyen');
const grand = BOUQUETS.find(b => b.id === 'grand');

console.log(`[Petit Bouquet]  : ${petit.passages} (${petit.priceFormatted})`);
console.log(`                 -> Caractéristique : ${petit.features[0]}`);
console.log(`[Moyen Bouquet]  : ${moyen.passages} (${moyen.priceFormatted})`);
console.log(`                 -> Caractéristique : ${moyen.features[0]}`);
console.log(`[Grand Bouquet]  : ${grand.passages} (${grand.priceFormatted})`);

if (petit.passages.includes('1 passage') && moyen.passages.includes('2 passages')) {
  console.log('✅ Configuration des bouquets conforme aux spécifications !\n');
} else {
  console.error('❌ Incohérence détectée dans les bouquets !\n');
}

// 2. Vérification de la base de données locale
console.log('--- 2. Vérification Base de Données Locale (data/db.json) ---');
const dbPath = path.resolve(__dirname, 'data/db.json');
if (fs.existsSync(dbPath)) {
  try {
    const raw = fs.readFileSync(dbPath, 'utf-8');
    const db = JSON.parse(raw);
    console.log('✅ Fichier db.json accessible.');
    console.log(`   - Clients enregistrés : ${db.clients?.length || 0}`);
    console.log(`   - Agents enregistrés  : ${db.agents?.length || 0}`);
    console.log(`   - Admins enregistrés  : ${db.admins?.length || 0}`);
    console.log(`   - Passages planifiés  : ${db.passages?.length || 0}`);
    console.log(`   - Réclamations        : ${db.complaints?.length || 0}`);
    console.log(`   - Dernier timestamp   : ${db.lastUpdated ? new Date(db.lastUpdated).toLocaleString() : 'N/A'}`);
  } catch (e) {
    console.error('❌ Erreur de lecture db.json:', e.message);
  }
} else {
  console.warn('⚠️ data/db.json non trouvé.');
}

// 3. Diagnostic Supabase (Lecture + Sauvegarde + Realtime)
console.log('\n--- 3. Diagnostic Supabase ---');
const env = loadEnvLocal();
const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL || env.VITE_SUPABASE_URL || '';
const supabaseKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || '';

if (!supabaseUrl || !supabaseKey) {
  console.warn('⚠️ Variables Supabase manquantes dans .env.local.');
} else {
  console.log(`• URL Supabase : ${supabaseUrl}`);
  console.log('• Clé configurée : Oui (Publishable Key)');
  try {
    const supabase = createClient(supabaseUrl, supabaseKey);
    const { data, error } = await supabase
      .from('app_state')
      .select('slice_key, data, timestamp')
      .order('slice_key');

    if (error) {
      if (error.code === 'PGRST205') {
        console.warn('⚠️ Connexion Supabase OK, mais la table "public.app_state" n\'existe pas encore.');
        console.warn('   -> Exécutez le fichier supabase/schema.sql dans votre Supabase SQL Editor.');
      } else {
        console.warn(`⚠️ Réponse Supabase (${error.code || 'ERR'}): ${error.message}`);
      }
    } else {
      console.log(`✅ Lecture Supabase PostgreSQL réussie ! (${data.length} collections synchronisées)`);
      data.forEach(row => {
        const count = Array.isArray(row.data) ? row.data.length : 0;
        console.log(`   - ${row.slice_key.padEnd(10)} : ${count} élément(s)`);
      });

      // Test de sauvegarde non destructif (mise à jour timestamp sur complaints)
      const existingComplaints = data.find(r => r.slice_key === 'complaints')?.data || [];
      const ts = Date.now();
      const { error: saveErr } = await supabase
        .from('app_state')
        .upsert(
          {
            slice_key: 'complaints',
            data: existingComplaints,
            timestamp: ts,
            updated_at: new Date(ts).toISOString()
          },
          { onConflict: 'slice_key' }
        );

      if (saveErr) {
        console.warn(`⚠️ Test d'écriture/sauvegarde échoué: ${saveErr.message}`);
      } else {
        console.log('✅ Test de sauvegarde (UPSERT PostgreSQL) réussi !');
      }
    }
  } catch (err) {
    console.warn('⚠️ Impossible de joindre Supabase depuis cet environnement:', err.message);
  }
}

console.log('\n====================================================');
console.log(' DIAGNOSTIC TERMINÉ');
console.log('====================================================');
