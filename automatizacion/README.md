# Automatización con Python

Programa `bot.py` para tres tareas: **subir precios**, **enviar la auditoría** al grupo de WhatsApp y **escribir a los mercaderistas** con las fotos de precio que faltan.

## Instalación (una vez, en el PC con Windows)
1. Instala Python 3.10+ (marca «Add Python to PATH») y Google Chrome.
2. En esta carpeta: `pip install -r requirements.txt` (no hace falta `playwright install`; usa tu Chrome).
3. Copia `config.example.json` a `config.json` y completa `clave`, `carpeta_excel` y el nombre del grupo. **No subas `config.json` a GitHub** (ya está en `.gitignore`).
4. Primera vez de WhatsApp: ejecuta `python bot.py auditoria --simular` y escanea el QR; la sesión queda guardada en la carpeta `perfil/`.

## Uso
| Comando | Qué hace |
|---|---|
| `python bot.py subir` | Sube a la página los Excel nuevos de la carpeta (Involves precios, promocional, ECM, check-in). Recuerda los ya subidos en `procesados.json`. |
| `python bot.py auditoria` | Entra a Auditoría → Último día, guarda la imagen y la envía al grupo con `@all Nos faltan encuestas de: …`. Si no falta ninguna subcadena, no envía nada. |
| `python bot.py mercaderista` | **Simula**: muestra a quién escribiría y el mensaje. Con `--enviar` lo manda de verdad (una pausa aleatoria entre mensajes, máximo `max_mensajes`). |
| `python bot.py todo` | subir + auditoría (agrega `--mercaderista --enviar` para incluir a los asesores). |

`--simular` deja el mensaje escrito en WhatsApp sin pulsar «Enviar», para revisarlo.

## Programarlo (Programador de tareas de Windows)
Ejemplo: subir y enviar auditoría todos los días a las 5:30 pm (el PC debe estar encendido y con tu sesión iniciada, porque WhatsApp Web necesita ventana):

```
schtasks /create /tn "Precios - subir y auditoria" /tr "python C:\ruta\precios\automatizacion\bot.py todo" /sc daily /st 17:30
schtasks /create /tn "Precios - mercaderistas" /tr "python C:\ruta\precios\automatizacion\bot.py mercaderista --enviar" /sc daily /st 18:00
```

## Avisos
- WhatsApp Web no tiene API oficial para esto: la automatización puede dejar de funcionar si WhatsApp cambia su pantalla, y enviar muchos mensajes seguidos puede hacer que bloqueen el número. Por eso hay pausas y un máximo por corrida.
- Prueba siempre primero con `--simular` (y `mercaderista` sin `--enviar`).
