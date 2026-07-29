# hermes-voice-proxy

Servicio mínimo que expone TTS y STT por HTTP para la
[app de escritorio](../../../desktop/hermes-desktop/README.md).

Existe por un motivo concreto: **el API server de Hermes no maneja audio.** Su
`/v1/capabilities` lo dice sin rodeos:

```json
{ "audio_api": false, "realtime_voice": false }
```

Así que la app de escritorio tiene que hacer STT y TTS por su cuenta. Este proxy
es lo que se lo permite **sin sacar la `OPENROUTER_API_KEY` del VPS**.

## Lo importante: no reimplementa nada

El proxy **ejecuta los mismos scripts que usa el gateway para Telegram**,
montados read-only desde `/root/.hermes/scripts`:

```yaml
volumes:
  - /root/.hermes/scripts:/scripts:ro
```

- TTS → `grok_tts.py` (`x-ai/grok-voice-tts-1.0`, voz `leo`, con la
  condensación previa vía `qwen/qwen3-8b`)
- STT → `openrouter_stt.py` (`openai/whisper-1`)

Eso garantiza que la voz de la app sea **idéntica** a la de Telegram, y que
cualquier cambio futuro en el TTS de Telegram lo herede sola. Si se cambia el
proveedor (`tts.provider` en `config.yaml`), hay que actualizar
`TTS_SCRIPT_NAME` en el `docker-compose.yml` de aquí.

## Endpoints

| Método | Ruta | Auth | Entrada | Salida |
|---|---|---|---|---|
| `GET` | `/health` | no | — | JSON de estado (lo usa la app para saber si el túnel está arriba) |
| `POST` | `/tts` | Bearer | `{"text": "...", "voice": "leo"}` | `audio/mpeg` |
| `POST` | `/stt` | Bearer | multipart, campo `file` | `{"text": "..."}` |

Auth: `Authorization: Bearer <API_SERVER_KEY>` — **el mismo secreto** que el API
server de Hermes, para que la app guarde una sola credencial.

## Red

`network_mode: host` y liga `127.0.0.1:9121`. **No** está expuesto a internet:
se alcanza solo por el túnel SSH de la app. Mismo criterio que gbrain — no
cambiar a `bridge` + `ports`, porque el server liga loopback dentro del
contenedor y un port-publish no lo alcanzaría.

## Despliegue

```bash
# En el VPS, en /root/hermes-voice-proxy/
cp .env.example .env      # rellenar OPENROUTER_API_KEY y API_SERVER_KEY
docker compose up -d --build
curl -s http://127.0.0.1:9121/health
```

Ambos valores se pueden copiar de `/root/.hermes/.env`:

```bash
KEY=$(grep '^API_SERVER_KEY=' /root/.hermes/.env | cut -d= -f2)
OR=$(grep '^OPENROUTER_API_KEY=' /root/.hermes/.env | cut -d= -f2)
printf 'OPENROUTER_API_KEY=%s\nAPI_SERVER_KEY=%s\n' "$OR" "$KEY" > .env
chmod 600 .env
```

## ⚠️ Gotcha resuelto: `if response:` NO sirve para comprobar auth en aiohttp

La primera versión tenía la autenticación **completamente rota** de una forma
que no daba ningún error visible. El patrón era el habitual:

```python
auth_err = _check_auth(request)
if auth_err:            # ← BUG
    return auth_err
```

`web.Response` de aiohttp implementa `__len__` (que devuelve **0** en una
respuesta todavía sin preparar) y **no** implementa `__bool__`. Python cae
entonces en `__len__` para evaluar la verdad, así que `if auth_err:` es
**siempre falso** y la comprobación se salta entera: cualquiera con acceso al
puerto podía sintetizar y transcribir sin credencial.

Se detectó porque una petición deliberada sin cabecera `Authorization` devolvió
`HTTP 200` en vez de `401`. La corrección es comparar explícitamente:

```python
if auth_err is not None:
    return auth_err
```

Verificado tras el arreglo:

```
/tts SIN auth          -> HTTP 401
/tts con auth MALA     -> HTTP 401
/stt SIN auth          -> HTTP 401
/tts con auth BUENA    -> HTTP 200  audio/mpeg  42240 bytes
/health (abierto)      -> HTTP 200
```

Si algún día se añade otro endpoint, **debe** usar `is not None`.

## Verificado end-to-end (2026-07-28)

Round-trip completo por el túnel desde Windows: texto de ~350 caracteres →
`/tts` → 290688 bytes de MP3 → `/stt` → transcripción correcta, visiblemente
condensada respecto al original (prueba de que el pre-pass de `grok_tts.py`
está actuando).
