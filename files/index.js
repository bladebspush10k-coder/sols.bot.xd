// ============================================================
//  Sol's RNG Stats — Discord ingestion bot
//  Reads two channels, parses messages, writes to Supabase.
//  Run on something always-on (Railway/Render/VPS/your AFK box).
// ============================================================
import { Client, GatewayIntentBits, Partials } from 'discord.js';
import { createClient } from '@supabase/supabase-js';
import 'dotenv/config';

const {
  DISCORD_TOKEN,
  SUPABASE_URL,
  SUPABASE_SERVICE_KEY,
  AURA_CHANNEL_ID,
  BIOME_CHANNEL_ID,
} = process.env;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false },
});

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, // privileged — enable in Dev Portal
  ],
  partials: [Partials.Message, Partials.Channel],
});

// ── PARSERS ────────────────────────────────────────────────

// Aura embed: "<display>(@<user>) HAS FOUND <Aura>, CHANCE OF 1 IN <rarity>"
//             fields: Rolls | Luck | Time Discovered
function parseAura(msg) {
  const e = msg.embeds[0];
  const text = (e?.description || e?.title || msg.content || '').replace(/\s+/g, ' ').trim();

  const found = text.match(/HAS FOUND\s+(.+?),\s*CHANCE OF 1 IN\s*([\d,\.]+)/i);
  const userM = text.match(/\(@\s*([^)]+?)\s*\)/);
  if (!found || !userM) return null;

  const displayName = text.split('(@')[0].trim();
  const fields = {};
  (e?.fields || []).forEach(f => { fields[f.name.trim().toLowerCase()] = f.value.trim(); });

  const num = s => (s ? parseInt(String(s).replace(/[^\d]/g, ''), 10) : null);

  return {
    roblox_username: userM[1].trim(),
    display_name: displayName || null,
    aura_name: found[1].trim(),
    rarity: num(found[2]),
    rolls_at_find: num(fields['rolls']),
    luck: fields['luck'] ? parseFloat(fields['luck'].replace(',', '.')) : null,
    discord_message_id: msg.id,
    found_at: new Date(msg.createdTimestamp).toISOString(),
  };
}

// Biome embed: "Biome Started - SAND STORM"  + "Join Server" link + footer "EggSol v..."
function parseBiome(msg) {
  const e = msg.embeds[0];
  const blob = `${e?.title || ''} ${e?.description || ''} ${msg.content || ''}`.replace(/\s+/g, ' ');
  const m = blob.match(/Biome Started\s*[-–]\s*([A-Za-z0-9 '_]+)/i);
  if (!m) return null;

  // server link: embed.url, a markdown link, or a button component
  let link = e?.url || null;
  const md = blob.match(/\((https?:\/\/[^\s)]+)\)/);
  if (!link && md) link = md[1];
  if (!link) {
    for (const row of msg.components || [])
      for (const c of row.components || [])
        if (c.url) link = c.url;
  }

  return {
    biome_name: m[1].trim(),
    server_link: link,
    bot_source: e?.footer?.text || null,
    started_at: new Date(e?.timestamp || msg.createdTimestamp).toISOString(),
    discord_message_id: msg.id,
  };
}

// ── WRITE HELPERS ──────────────────────────────────────────
async function handleAura(msg) {
  const a = parseAura(msg);
  if (!a) return;

  await supabase.from('auras').upsert(a, { onConflict: 'discord_message_id', ignoreDuplicates: true });

  if (a.rolls_at_find) {
    await supabase.from('roll_snapshots').upsert({
      roblox_username: a.roblox_username,
      total_rolls: a.rolls_at_find,
      luck: a.luck,
      ts: a.found_at,
      source: 'aura_message',
      source_message_id: msg.id,
    }, { onConflict: 'source_message_id', ignoreDuplicates: true });
  }
  console.log(`[aura] ${a.roblox_username} → ${a.aura_name} (1 in ${a.rarity})`);
}

async function handleBiome(msg) {
  const b = parseBiome(msg);
  if (!b) return;
  await supabase.from('biomes').upsert(b, { onConflict: 'discord_message_id', ignoreDuplicates: true });
  console.log(`[biome] ${b.biome_name}`);
}

// ── EVENTS ─────────────────────────────────────────────────
client.on('messageCreate', async (msg) => {
  try {
    if (msg.channelId === AURA_CHANNEL_ID)  await handleAura(msg);
    if (msg.channelId === BIOME_CHANNEL_ID) await handleBiome(msg);
  } catch (err) {
    console.error('handler error:', err);
  }
});

// Optional: backfill the last N messages on startup
async function backfill(channelId, handler, limit = 100) {
  const ch = await client.channels.fetch(channelId).catch(() => null);
  if (!ch) return;
  const msgs = await ch.messages.fetch({ limit });
  for (const m of msgs.values()) await handler(m);
  console.log(`backfilled ${msgs.size} from ${channelId}`);
}

client.once('ready', async () => {
  console.log(`logged in as ${client.user.tag}`);
  if (AURA_CHANNEL_ID)  await backfill(AURA_CHANNEL_ID, handleAura);
  if (BIOME_CHANNEL_ID) await backfill(BIOME_CHANNEL_ID, handleBiome);
});

client.login(DISCORD_TOKEN);
