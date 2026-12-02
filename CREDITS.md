# Crediti

## Modelli 3D — `public/props/nature.glb`
Tutti i modelli sono **CC0 1.0 (pubblico dominio)**: uso libero anche commerciale, nessuna attribuzione obbligatoria.

| Autore | Pacchetto | Modelli usati | Licenza |
|---|---|---|---|
| Quaternius ([quaternius.com](https://quaternius.com)) | Stylized Nature MegaKit | CommonTree 1, 2, 3, 5 · Pine 1, 2 · Bush Common Flowers · Rock Medium 1, 2, 3 · Fern 1 · Mushroom Common · Pebble Round 1, 3 · Clover 1 · Plant 7 · Flower 3 Group · Flower 4 Group | CC0 1.0 |

File scaricati dalla raccolta CC0 [Touhid-HZ/shooter-asset-library](https://github.com/Touhid-HZ/shooter-asset-library) (vedi il suo `ATTRIBUTION.md`), poi uniti e ottimizzati con `scripts/pack-props.mjs` (texture WebP 512 px, geometria quantizzata).

## Personaggio animato — `public/avatars/mage.glb`
**CC0 1.0**. *Hooded Adventurer* di Quaternius ([quaternius.com](https://quaternius.com), pacchetto Ultimate Animated Character), 24 animazioni. Copia ottimizzata (meshopt) dal pacchetto npm `@netforge/asset-library-files` (CC0, vedi il suo `NOTICE`). Usato per il rivale del duello e i maghi nemici; il bastone è il nostro.

## Mani e armi in prima persona — `src/systems/player/assets/`
- **Mani riggate** (`hand-left.glb`, `hand-right.glb`, `glove-left.glb`): modelli *Hand_low_L/R* e *Hand_Glove_low_L* di [Godot XR Tools](https://github.com/GodotVR/godot-xr-tools) — **MIT**, Copyright (c) 2018-2023 Bastiaan Olij and Contributors. Testo della licenza in `src/systems/player/assets/LICENSE-godot-xr-tools.txt`. Convertiti da glTF a GLB, scheletro OpenXR invariato.
- **Spada** (`sword.glb`): *sword_1handed* di Kay Lousberg, [KayKit Character Pack: Adventurers](https://kaylousberg.itch.io/kaykit-adventurers) ([GitHub](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0)) — **CC0 1.0**. Texture ridotta a 128 px.

## Interfaccia (HUD "Tocco")
- **Pulsanti rotondi e joystick**: Kenney, *Onscreen Controls* (stile "shaded dark") — CC0 1.0, nessuna attribuzione obbligatoria. [kenney.nl](https://kenney.nl/assets/onscreen-controls). File in `src/systems/ui/assets/kenney-*.png`.
- **Icone di incantesimi, combo e aure**: [game-icons.net](https://game-icons.net) — CC BY 3.0 ([licenza](https://creativecommons.org/licenses/by/3.0/)). Tracciati presi dal pacchetto npm `@iconify-json/game-icons`, in `src/systems/ui/gameIcons.ts`.
  - di **Lorc** ([lorcblog.blogspot.com](http://lorcblog.blogspot.com)): fireball, lightning-arc, wind-slap, snowflake-1, vortex, tornado, sprout, sands-of-time, magic-shield, sonic-boom, shatter, fire-breath, burning-dot, snail, sprint, bubble-field, cracked-shield, magic-portal, circle-cage, fist, rune-stone, meditation, mailed-fist, energy-sword, shield-reflect, chained-heart, scroll-unfurled
  - di **Delapouite** ([delapouite.com](https://delapouite.com)): bow-arrow, steam, plant-roots, knocked-out-stars, silenced, lungs, flail
  - di **Sbed** ([opengameart.org](https://opengameart.org/content/95-game-icons)): health-increase, water-drop

## Suoni — `public/sfx/`
Tutti **CC0 1.0**. Kenney ([kenney.nl](https://kenney.nl)): *Impact Sounds*, *Interface Sounds*, *RPG Audio* (`impact.ogg`, `hit.ogg`, `hurt.ogg`, `dash.ogg`, `land.ogg`, `ui.ogg`, `confirm.ogg`). Copie ottimizzate prese dal pacchetto npm `@netforge/asset-library-files` (CC0, vedi il suo `NOTICE`). Il resto dei suoni è sintetizzato in `src/adapters/audio/audio.ts`.

## Caratteri
- **Cinzel** di Natanael Gama — SIL Open Font License 1.1 (pacchetto `@fontsource/cinzel`)
- **Inter** di Rasmus Andersson — SIL Open Font License 1.1 (pacchetto `@fontsource-variable/inter`)

## Librerie
three.js (MIT), Rapier (Apache-2.0), MediaPipe (Apache-2.0), zod (MIT), ws (MIT).

## Idee e struttura del combattimento
Il nucleo di combattimento (`src/combat/`) e alcune idee del HUD (aure con timer, numeri volanti con "colpo grosso" relativo alla tua media, vignetta della vita bassa, coda di lancio, ritorni decrescenti) sono ispirati a [world-of-claudecraft](https://github.com/levy-street/world-of-claudecraft) di Levy Street, codice con licenza MIT (Copyright (c) 2026 Levy Street). Il codice qui è scritto da zero per Manomagia; nessuna risorsa grafica o sonora di quel progetto è usata.
