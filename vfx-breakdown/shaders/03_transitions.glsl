// AGENTE 3 — Procedural Luminous Transition Engine (GLSL Fragment Shader)
// Signature: Core #FFF3C4 | Halo #FF8C24 | Additive Bloom 18-28 px
// Emissive edge derived mathematically from the exact same SDF as the mask:
//   edge = smoothstep(w, 0.0, abs(sdf - threshold))

#version 330 core

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPassFrom;
uniform sampler2D uPassTo;
uniform sampler2D uAuxPositionExr;   // 32-bit float World-Space (X, Y, Z)
uniform sampler2D uAuxSubjectAlpha;  // Cryptomatte/binary subject silhouette

uniform int   uTransitionType;       // 0..7
uniform float uProgress;             // [0..1]
uniform vec3  uSubjectOriginWorld;   // O_subject(t)
uniform float uMaxSphereRadius;      // R_max in meters
uniform vec3  uCoreColor;            // #FFF3C4 in linear RGB
uniform vec3  uHaloColor;            // #FF8C24 in linear RGB

float evaluateTransitionSdf(vec2 uv, float p) {
    if (uTransitionType == 1) {
        // horizon_scan
        return abs(uv.y - 0.58) - (p * 0.65);
    } else if (uTransitionType == 2) {
        // radial_portal
        vec2 d = vec2((uv.x - 0.5) * (9.0 / 16.0), uv.y - 0.54);
        return length(d) - (p * 0.85);
    } else if (uTransitionType == 3) {
        // diagonal_sweep_pos (+75 deg)
        float rad = radians(75.0);
        float proj = (uv.x - 0.5) * cos(rad) + (uv.y - 0.5) * sin(rad);
        return proj - mix(-0.78, 0.78, p);
    } else if (uTransitionType == 4) {
        // diagonal_sweep_neg (-45 deg)
        float rad = radians(-45.0);
        float proj = (uv.x - 0.5) * cos(rad) + (uv.y - 0.5) * sin(rad);
        return proj - mix(-0.82, 0.82, p);
    } else if (uTransitionType == 5) {
        // silhouette_dilation driven by AUX_SUBJECT_ALPHA
        float alpha = texture(uAuxSubjectAlpha, uv).r;
        vec2 d = (uv - vec2(0.5, 0.47)) / vec2(0.16, 0.28);
        float dist = length(d) * 0.22 * (1.0 - alpha * 0.65);
        return dist - (p * 0.92);
    } else if (uTransitionType == 6) {
        // horizontal_curtain
        return uv.y - (p * 1.08 - 0.04);
    } else if (uTransitionType == 7) {
        // world_sphere_wave: d(x,y) = ||P_world(x,y) - O_subject(t)||_2 - R(t)
        vec3 pWorld = texture(uAuxPositionExr, uv).xyz;
        float dist3d = length(pWorld - uSubjectOriginWorld);
        return (dist3d - p * uMaxSphereRadius) / max(0.001, uMaxSphereRadius);
    }
    return -1.0; // 0 = kinetic_activation
}

void main() {
    vec4 fromCol = texture(uPassFrom, vUv);
    vec4 toCol = texture(uPassTo, vUv);

    if (uTransitionType == 0) {
        fragColor = toCol;
        return;
    }

    float p = clamp(uProgress, 0.0, 1.0);
    float sdf = evaluateTransitionSdf(vUv, p);
    float mask = 1.0 - smoothstep(-0.006, 0.006, sdf);

    float fade = smoothstep(0.0, 0.08, p) * (1.0 - smoothstep(0.92, 1.0, p));
    float coreEdge = smoothstep(0.012, 0.0, abs(sdf)) * fade;
    float haloEdge = smoothstep(0.048, 0.0, abs(sdf)) * fade;

    vec3 rgb = mix(fromCol.rgb, toCol.rgb, mask);
    vec3 glow = uCoreColor * (coreEdge * 1.55) + uHaloColor * (haloEdge * 0.95);
    fragColor = vec4(rgb + glow, 1.0);
}
