# Especificación `MotionCaptureClip` v1 (StageCraft)

Este documento define el formato JSON intermedio y agnóstico de StageCraft para trasladar captura de movimiento 3D a poses articuladas (`BodyPose` en `poseTracks`), permitiendo desacoplar el motor de extracción (Fase 1 en navegador con MediaPipe Web, Fase 2 con modelos profundos GPU como GVHMR o FlowHMR) del retargeter puro en `src/engine/motionRetargeter.ts`.

## 1. Sistema de coordenadas y convenciones

- **`coordinateSystem`**: `'y-up-rh-meters'` (obligatorio en v1).
  - Mano derecha (*right-handed*), unidades en **metros**.
  - `+y`: arriba (vertical respecto al suelo).
  - `+z`: hacia el frente del bailarín o hacia la cámara (en el modelo de StageCraft, frente al público).
  - `+x`: izquierda anatómica de un bailarín mirando hacia `+z` (equivalente a la derecha de la imagen cuando el bailarín mira a cámara).
- **`isWorldGrounded`**:
  - `false`: coordenadas relativas a la pelvis (por ejemplo, `worldLandmarks` de MediaPipe Pose). El retargeter reconstruye la altura de la pelvis apoyando el pie más bajo en `y = 0` (compensando `hipOffsetY = -0.04 m`).
  - `true`: coordenadas ancladas al mundo con suelo en `y = 0` (por ejemplo, salidas de GVHMR, FlowHMR o clips sintéticos de StageCraft).
- **`timeSec`**: segundos desde el inicio del clip (`>= 0`), ordenados de forma ascendente.
- **`confidence`**: número finito en `[0, 1]` por articulación (`0` = ocluida/inválida, `1` = máxima confianza).

## 2. Esquema JSON completo (`schemaVersion: 1`)

```json
{
  "schemaVersion": 1,
  "coordinateSystem": "y-up-rh-meters",
  "isWorldGrounded": false,
  "fps": 15,
  "durationSec": 4.2,
  "source": "mediapipe-web",
  "sourceMedia": {
    "fileName": "baile-ensayo.mp4",
    "trimStartSec": 1.0,
    "trimEndSec": 5.2,
    "videoWidth": 1080,
    "videoHeight": 1920
  },
  "subjectId": "dancer-0",
  "frames": [
    {
      "timeSec": 0,
      "joints": {
        "pelvis": { "x": 0.0, "y": 0.0, "z": 0.0, "confidence": 0.99 },
        "spine": { "x": 0.0, "y": 0.24, "z": 0.0, "confidence": 0.98 },
        "chest": { "x": 0.0, "y": 0.48, "z": 0.0, "confidence": 0.98 },
        "head": { "x": 0.0, "y": 0.72, "z": 0.0, "confidence": 0.95 },
        "shoulderL": { "x": 0.19, "y": 0.46, "z": 0.0, "confidence": 0.98 },
        "elbowL": { "x": 0.28, "y": 0.19, "z": -0.02, "confidence": 0.92 },
        "handL": { "x": 0.32, "y": -0.05, "z": 0.06, "confidence": 0.90 },
        "shoulderR": { "x": -0.19, "y": 0.46, "z": 0.0, "confidence": 0.98 },
        "elbowR": { "x": -0.28, "y": 0.19, "z": -0.02, "confidence": 0.92 },
        "handR": { "x": -0.32, "y": -0.05, "z": 0.06, "confidence": 0.90 },
        "hipL": { "x": 0.105, "y": 0.0, "z": 0.0, "confidence": 0.99 },
        "kneeL": { "x": 0.12, "y": -0.44, "z": 0.04, "confidence": 0.96 },
        "footL": { "x": 0.13, "y": -0.88, "z": 0.02, "confidence": 0.94 },
        "hipR": { "x": -0.105, "y": 0.0, "z": 0.0, "confidence": 0.99 },
        "kneeR": { "x": -0.12, "y": -0.44, "z": 0.04, "confidence": 0.96 },
        "footR": { "x": -0.13, "y": -0.88, "z": 0.02, "confidence": 0.94 }
      },
      "headForward": { "x": 0.0, "y": 0.0, "z": 1.0 },
      "rootImageOffset": { "x": 0.5, "y": 0.52, "scale": 0.32 },
      "overlay2D": {
        "pelvis": { "x": 0.5, "y": 0.52, "confidence": 0.99 }
      },
      "stageRoot2D": { "x": 0.0, "y": 2.0, "facingDeg": 0 }
    }
  ]
}
```

### Campos raíz

| Campo | Tipo | Obligatorio | Descripción |
| :--- | :--- | :---: | :--- |
| `schemaVersion` | `1` | Sí | Versión del esquema. |
| `coordinateSystem` | `'y-up-rh-meters'` | Sí | Convención de ejes y unidades. |
| `isWorldGrounded` | `boolean` | Sí | `true` si el suelo está fijado en `y = 0`. |
| `fps` | `number` (`> 0`, `<= 240`) | Sí | Frecuencia nominal de muestreo del clip. |
| `durationSec` | `number` (`>= 0`) | Sí | Duración total del clip en segundos. |
| `source` | enum | Sí | `'mediapipe-web' \| 'gvhmr' \| 'flowhmr' \| 'smpl-json' \| 'external-json'`. |
| `sourceMedia` | objeto | No | Metadatos del video origen (`fileName`, `trimStartSec`, `trimEndSec`, `videoWidth`, `videoHeight`). |
| `subjectId` | `string` | No | Reservado para Fase 2 (seguimiento multi-bailarín). |
| `frames` | `MotionCaptureFrame[]` | Sí | Al menos un frame ordenado por `timeSec`. |

### Campos por frame (`MotionCaptureFrame`)

- **`timeSec`** (obligatorio): instante relativo en segundos (`>= 0`).
- **`joints`** (obligatorio): objeto con exactamente las 16 claves `SkeletonJointId`, cada una con `{ x, y, z, confidence }`.
- **`headForward`** (opcional): vector unitario en el espacio del clip que apunta hacia donde mira la cabeza (permite calcular `headTurnDeg`).
- **`rootImageOffset`** (opcional): `{ x, y, scale? }` normalizados `[0, 1]` en imagen 2D para estimación de saltos con cámara fija.
- **`overlay2D`** (opcional): mapa parcial `SkeletonJointId -> { x, y, confidence }` en coordenadas normalizadas `[0, 1]` para superposición sobre el video o vista previa.
- **`stageRoot2D`** (opcional, reservado para Fase 2): `{ x, y, facingDeg? }` en metros de escenario para trayectoria global.

## 3. Tabla de mapeo de articulaciones (16 joints)

| StageCraft `SkeletonJointId` | MediaPipe Pose 33 (`worldLandmarks`) | SMPL 24 (GVHMR / FlowHMR / WHAM / 4D-Humans) | COCO 17 (MMPose / RTMPose) |
| :--- | :--- | :--- | :--- |
| `pelvis` | `mid(23, 24)` | `0` (`pelvis`) | `mid(11, 12)` |
| `spine` | `mid(pelvis, chest)` | `3` (`spine1`) o `6` (`spine2`) | `mid(pelvis, chest)` |
| `chest` | `mid(11, 12)` | `9` (`spine3`) o `mid(16, 17)` | `mid(5, 6)` |
| `head` | `mid(7, 8)` (o nariz `0` si orejas `< 0.25`) | `15` (`head`) | `mid(3, 4)` (o nariz `0`) |
| `shoulderL` | `11` (`left_shoulder`) | `16` (`left_shoulder`) | `5` (`left_shoulder`) |
| `elbowL` | `13` (`left_elbow`) | `18` (`left_elbow`) | `7` (`left_elbow`) |
| `handL` | `15` (`left_wrist`) | `20` (`left_wrist`) | `9` (`left_wrist`) |
| `shoulderR` | `12` (`right_shoulder`) | `17` (`right_shoulder`) | `6` (`right_shoulder`) |
| `elbowR` | `14` (`right_elbow`) | `19` (`right_elbow`) | `8` (`right_elbow`) |
| `handR` | `16` (`right_wrist`) | `21` (`right_wrist`) | `10` (`right_wrist`) |
| `hipL` | `23` (`left_hip`) | `1` (`left_hip`) | `11` (`left_hip`) |
| `kneeL` | `25` (`left_knee`) | `4` (`left_knee`) | `13` (`left_knee`) |
| `footL` | `27` (`left_ankle`) | `7` (`left_ankle`) | `15` (`left_ankle`) |
| `hipR` | `24` (`right_hip`) | `2` (`right_hip`) | `12` (`right_hip`) |
| `kneeR` | `26` (`right_knee`) | `5` (`right_knee`) | `14` (`right_knee`) |
| `footR` | `28` (`right_ankle`) | `8` (`right_ankle`) | `16` (`right_ankle`) |

### Conversión de ejes de MediaPipe (`worldLandmarks`)
MediaPipe entrega `x` hacia la derecha de imagen, `y` hacia abajo y `z` alejándose de la cámara:
```ts
clip = { x: lm.x, y: -lm.y, z: -lm.z, confidence: lm.visibility }
```

## 4. Guía de integración para Fase 2 (GVHMR / FlowHMR / GPU)

1. Ejecuta el modelo de malla 3D global (por ejemplo GVHMR o FlowHMR) y obtén las posiciones 3D de las 24 articulaciones SMPL por frame en metros (`y` arriba).
2. Alinea el sistema de ejes para que `+y` sea arriba y `+x` corresponda a la izquierda anatómica del sujeto mirando a `+z`:
   - Si la salida usa `Y-up`, mano derecha, basta con rotar alrededor de `Y` si el frente inicial difiere.
   - Si la salida usa `Z-up` (por ejemplo Blender), convierte `(x, y, z) -> (x, z, -y)`.
3. Resta el mínimo `y` global de los tobillos para garantizar el plano de suelo en `y = 0` y marca `"isWorldGrounded": true`.
4. Mapea las 16 articulaciones según la tabla anterior (con `confidence: 1.0` o la visibilidad/confianza del detector 2D previo).
5. Opcionalmente calcula `headForward` como el vector normalizado hacia adelante de la cabeza (`R_head * (0, 0, 1)`) y guarda la trayectoria global en `stageRoot2D` (reservado para Fase 2).
6. Importa el archivo resultante desde StageCraft en **Video → Pose → pestaña «Clip JSON»**. El retargeter y el preview lado a lado funcionan sin cambios.

## 5. Limitaciones conocidas de la Fase 1 (monocular en navegador)

- **Profundidad `z` ruidosa:** al estimar 3D desde una sola cámara, las torsiones de torso y el movimiento de brazos/piernas hacia adelante o atrás tienen mayor varianza que el plano frontal `(x, y)`.
- **Saltos:** la opción *Estimar saltos (cámara fija)* usa desplazamiento vertical 2D de los pies respecto al suelo; falla si la cámara panea, hace zoom o los pies salen del cuadro.
- **Un solo bailarín:** MediaPipe se ejecuta con `numPoses: 1`. El seguimiento multi-bailarín (`subjectId`) queda reservado para Fase 2.
- **Videos cintura-arriba / oclusión:** si los pies tienen baja confianza (`< minConfidence`), el retargeter interpola o recurre a pies neutros sin sacudir la altura de la pelvis.
- **Reproducción determinista:** el retargeter genera keyframes `poseTracks` con `easing: 'linear'` y `source: 'mocap'`; el evaluador suprime la caminata automática dentro de estos tramos para conservar intacta la captura.
