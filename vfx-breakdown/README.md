# VFX Breakdown Coreográfico 9:16 — Brazo de Pipeline v2.0

Brazo técnico determinista y multi-agente integrado en **StageCraft (`stagecraft-choreo-sim`)** para diseñar, previsualizar y ejecutar videos verticales **`1080x1920` (9:16) pixel-locked oner** que evolucionan desde `01 RIG` hasta `09 TEXTURES` / `10 FINAL` con transiciones luminosas SDF sincronizadas al audio.

## Arquitectura del Brazo

```text
vfx-breakdown/
├── SYSTEM_PROMPT_V2.md               # Especificación maestra del Orquestador v2.0
├── requirements.txt                  # Dependencias Python (librosa, opencv, numpy, Pillow, OpenEXR)
├── scripts/
│   ├── extract_beats.py              # Agente 1: librosa + ffprobe -> 01_beat_map.json
│   ├── 02_render_pipeline.py         # Agente 2: Blender Headless (bpy) bake .abc/.mdd + pases + EXR 32-bit
│   ├── 03_transition_compositor.py   # Agente 3: Compositor SDF + bloom aditivo + world_sphere_wave
│   ├── 04_hud_renderer.py            # Agente 4: HUD en Zona Segura 9:16 + scrim adaptativo + FFmpeg AAC 320k
│   └── 05_qa_audit.py                # Agente 5: Clean-Room QA (ffprobe + IoU >= 0.995 + qa_contact_sheet.png)
├── shaders/
│   └── 03_transitions.glsl           # Fragment shader GLSL para las 8 geometrías SDF
└── workflows/
    └── 02_comfy_workflow.json        # Agente 2 (MODE_HYBRID_AI): Depth + Normal + OpenPose + Temporal Attention
```

## Flujo de Ejecución (Proxy -> HITL 1 -> QA -> HITL 2 -> Master)

1. **Instalar dependencias Python:**
   ```bash
   pip install -r vfx-breakdown/requirements.txt
   ```
2. **Agente 1 — Extraer beats exactos desde audio (`01_beat_map.json`):**
   ```bash
   python3 vfx-breakdown/scripts/extract_beats.py --audio track.wav --fps 30 --out out/01_beat_map.json
   ```
3. **🛑 Compuerta HITL 1:** Auditar `01_beat_map.json` (tabla de fases, intro neutra `1.5–2.0s`, cortes cada `1.2–2.0s`, geometrías alternadas) y aprobar el presupuesto del Draft Proxy (`540x960 @ 15fps`).
4. **Agente 2 — Hornear `.abc`/`.mdd` y renderizar Draft Proxy (`540x960 @ 15fps`):**
   ```bash
   blender --background scene.blend --python vfx-breakdown/scripts/02_render_pipeline.py -- \
     --beat-map out/01_beat_map.json --out out/proxy_renders --profile draft_proxy
   ```
   *(Si `PIPELINE_MODE == MODE_HYBRID_AI`, alimentar `vfx-breakdown/workflows/02_comfy_workflow.json` con `07_DEPTH`, `06_NORMALS`, `02_ANIMATION` y `AUX_SUBJECT_ALPHA`.)*
5. **Agente 3 — Componer transiciones luminosas SDF:**
   ```bash
   python3 vfx-breakdown/scripts/03_transition_compositor.py \
     --beat-map out/01_beat_map.json --renders out/proxy_renders --out out/proxy_composite
   ```
6. **Agente 4 — Renderizar HUD en Zona Segura 9:16 y multiplexar audio:**
   ```bash
   python3 vfx-breakdown/scripts/04_hud_renderer.py \
     --beat-map out/01_beat_map.json --frames-dir out/proxy_composite \
     --audio track.wav --out out/vfx_breakdown_proxy_540x960.mp4
   ```
7. **Agente 5 — Auditoría Clean-Room QA (`05_qa_report.json` + `qa_contact_sheet.png`):**
   ```bash
   python3 vfx-breakdown/scripts/05_qa_audit.py \
     --beat-map out/01_beat_map.json --renders out/proxy_renders \
     --composite-dir out/proxy_composite_hud \
     --report out/05_qa_report.json --contact-sheet out/qa_contact_sheet.png
   ```
8. **🛑 Compuerta HITL 2:** Solo si `05_qa_report.json` reporta `"status": "PASS"` (`IoU >= 0.995` en 5 frames y `0 px` de solapamiento en Zona Segura Reels/TikTok/Shorts) y tras inspección visual de `qa_contact_sheet.png`, relanzar Agentes 2–4 con `--profile master` (`1080x1920`).

## Interfaz Interactiva Integrada
También puedes operar todo este flujo interactivamente desde la app web **StageCraft** activando la pestaña **`VFX Breakdown 9:16`** en la barra superior:
- Sincroniza automáticamente el BPM, duración y performers desde tu coreografía activa.
- Previsualiza en tiempo real los 10 pases + pases auxiliares EXR, las 8 transiciones luminosas SDF, el HUD en Zona Segura y el overlay de Reels/TikTok/Shorts.
- Respeta estrictamente las compuertas **HITL 1** y **HITL 2** y exporta cada script/JSON o el video 9:16 directo desde el navegador.
