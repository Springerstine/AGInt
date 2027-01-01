# Home dashboard (Home Assistant)

AGInt is a **client and dashboard** for an existing Home Assistant instance — not a second automation engine. HA remains the device hub (Zigbee/Z-Wave/Matter/MQTT). AGInt holds the long-lived token on the server, proxies REST/WebSocket, and ships `#home` plus optional `home_*` chat tools.

## Setup

1. In Home Assistant: **Profile → Long-Lived Access Tokens → Create Token**.
2. In AGInt Settings (`#settings`) → **Home Assistant**:
   - Enable Home (`AGINT_HA=1`)
   - HA base URL, e.g. `http://homeassistant.local:8123`
   - Paste the token (write-only; GET returns `haTokenSet: true/false` only)
3. Open `#home`.

Or set in `.env`:

```bash
AGINT_HA=1
HA_URL=http://homeassistant.local:8123
HA_TOKEN=eyJ…your-token…
```

Do **not** set `AGINT_HOME=1` for this. `AGINT_HOME` is the AGInt program directory (e.g. `C:\Users\…\Developer\AGInt`). A mistaken boolean there makes `./deploy` look for `1\bonsai-2`.

## Dashboard map

| Surface | Behavior |
| --- | --- |
| Hero | Connection chip, entity count, devices-on count |
| Status chips | Lights on, locks, climate, weather (horizontal scroll on mobile) |
| Rooms | Grouped by HA `area_id`, else domain buckets |
| Tiles | Tap toggles lights/switches/locks/covers; climate opens ± sheet |
| Detail sheet | Brightness, cover position, climate setpoint |
| Live | Hub ↔ HA WebSocket (`state_changed`); UI ↔ hub **SSE** |

## Hub API

| Method | Path | Role |
| --- | --- | --- |
| GET | `/handoff/home/status` | `{ enabled, configured, reachable, haUrlHost, entityCount }` — never returns the token |
| GET | `/handoff/home/entities` | Grouped entities + status chips |
| POST | `/handoff/home/call` | `{ entity_id, service?, domain?, data? }` → HA `call_service` |
| GET | `/handoff/home/stream` | SSE of state patches |

Session / loopback auth matches other `/handoff/*` routes when `AGINT_HUB_AUTH=1`.

## Chat tools

When Home is enabled and the route allows tools, AGInt advertises:

- `home_list_entities` — list real `entity_id`s (call this first)
- `home_get_state` — one entity
- `home_call_service` — toggle / lock / set_temperature / …

Plan messages tell Bonsai not to invent entity ids. Risky calls still pass decision kernel’s `tool_call` pack on the chat path. Dashboard taps are explicit user actions (same trust as the HA app).

## Security

- Token stays on the hub; Settings GET never echoes it.
- No browser → HA WebSocket (avoids CORS and token leakage).
- Hub LAN IP allowlist still applies; no WAN exposure beyond existing hub policy.
- Destructive services (e.g. unlock) from chat still go through decision kernel tool guard.

## Code

- `src/home/` — config, REST client, areas, live WS→SSE, tools, selftest
- `src/components/Home.tsx` — `#home` UI
- Wired from `src/handoff-server.ts` and Settings `.env` writer
