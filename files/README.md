# Sol's RNG Stats Dashboard — backend

Three pieces:

1. **Supabase** — database + auth (`supabase_schema.sql`)
2. **Discord bot** — reads your two channels → Supabase (`bot/`)
3. **Next.js frontend on Vercel** — reads Supabase, shows the dashboard (the prototype `dashboard.html` is the visual target)

---

## 1. Supabase

1. Create a project at supabase.com.
2. SQL Editor → paste `supabase_schema.sql` → Run.
3. Project Settings → API → copy `URL`, `anon` key (frontend), `service_role` key (bot only).

## 2. Discord bot

- Developer Portal → New Application → Bot → **enable MESSAGE CONTENT INTENT**.
- Invite it to your server with **Read Messages / View Channel** + **Read Message History** on the aura & biome channels.
- Turn on Discord Developer Mode → right-click each channel → Copy Channel ID.

```bash
cd bot
cp .env.example .env      # fill in the values
npm install
npm start
```

On boot it backfills the last 100 messages per channel, then listens live.
Host it anywhere always-on: Railway, Render, Fly.io, a small VPS, or your AFK machine.
(It can't run on Vercel — serverless can't hold a Discord gateway connection.)

### IMPORTANT — the aura channel
A bot cannot read your personal DMs (that needs a self-bot, which is against
Discord ToS and bans the account). Route the "Sol's Stat Tracker" aura messages
into a **channel** in your server (webhook or the notifier's channel output),
then this bot reads that channel. The biome channel already works this way.

---

## 3. Frontend (Next.js → Vercel)

The prototype `dashboard.html` is the design + UX target. Porting = swap the
mock arrays for these Supabase queries. Two snippets you'll need:

### Roblox avatar — server-side API route (avoids CORS)
`app/api/roblox/route.js`
```js
export async function GET(req) {
  const name = new URL(req.url).searchParams.get('u');
  const u = await fetch('https://users.roblox.com/v1/usernames/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usernames: [name], excludeBannedUsers: false }),
  }).then(r => r.json());
  const id = u?.data?.[0]?.id;
  if (!id) return Response.json({ error: 'not found' }, { status: 404 });
  const t = await fetch(
    `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${id}&size=150x150&format=Png`
  ).then(r => r.json());
  return Response.json({ id, avatar: t?.data?.[0]?.imageUrl });
}
```

### Data queries (mirror the prototype arrays)
```js
import { createClient } from '@supabase/supabase-js';
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,
                        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

const user = 'frezibro';

// auras log
const { data: auras } = await sb.from('auras')
  .select('*').eq('roblox_username', user).order('found_at', { ascending: false });

// rolls over time
const { data: snaps } = await sb.from('roll_snapshots')
  .select('ts,total_rolls,luck').eq('roblox_username', user).order('ts');

// biomes (global)
const { data: biomes } = await sb.from('biomes')
  .select('*').order('started_at', { ascending: false }).limit(50);

// glove progress (RLS = current user only)
const { data: gloves } = await sb.from('glove_progress').select('*');

// save a glove edit + history (date-stamped, as you wanted)
await sb.from('glove_progress').upsert(
  { user_id: uid, item_id: 'exo-g', completion: 80 }, { onConflict: 'user_id,item_id' });
await sb.from('glove_progress_history').insert(
  { user_id: uid, item_id: 'exo-g', completion: 80 });
```

For live updates, subscribe with `sb.channel('auras').on('postgres_changes', …)`.

### PWA ("add to home screen")
Add `public/manifest.json` + a service worker (or `next-pwa`). Then mobile users
get an "Add to Home Screen" install. The dashboard layout is already responsive.

---

### Notes on the data
- The aura messages give **rarity** ("1 in X"), not a market value — the prototype's
  "value" column should be relabeled "rarity" in the real build.
- `rolls_at_find` from each aura message is the roll-counter snapshot — daily rolls
  = differences between consecutive snapshots. Sparse on slow days; add manual
  snapshots if you want a denser line.
