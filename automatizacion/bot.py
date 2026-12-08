#!/usr/bin/env python3
"""
Automatización de "Precios y promociones" (SGF Global).

  python bot.py subir          Sube a la página los Excel nuevos que haya en la carpeta configurada.
  python bot.py auditoria      Toma la imagen de Auditoría (último día) y la envía al grupo de WhatsApp.
  python bot.py mercaderista   Envía por WhatsApp a cada asesor la lista de fotos de precio que le faltan.
  python bot.py todo           subir + auditoria (+ mercaderista si pones --mercaderista)

Opciones útiles:
  --simular     Hace todo menos pulsar "Enviar" en WhatsApp (el mensaje queda escrito para que lo revises).
  --enviar      (solo mercaderista) Envía de verdad; sin esta opción solo muestra a quién escribiría.
  --visible     Muestra la ventana del navegador (siempre visible para WhatsApp).

Configuración: config.json (copia config.example.json). La contraseña puede ir en la variable de
entorno PRECIOS_PASS en vez del archivo. NO subas config.json a GitHub (ya está en .gitignore).
"""
import argparse, json, os, random, re, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright, TimeoutError as PWTimeout

AQUI = Path(__file__).resolve().parent
CFG = {"url": "https://djdelgadovalverde-beep.github.io/precios/", "usuario": "admin", "clave": "",
       "carpeta_excel": str(Path.home() / "Descargas" / "precios"), "grupo_auditoria": "Supervisores CN",
       "pausa_min_s": 8, "pausa_max_s": 20, "max_mensajes": 40}


def cargar_config():
    f = AQUI / "config.json"
    if f.exists():
        CFG.update(json.loads(f.read_text(encoding="utf-8")))
    CFG["url"] = os.environ.get("PRECIOS_URL", CFG["url"])
    CFG["usuario"] = os.environ.get("PRECIOS_USER", CFG["usuario"])
    CFG["clave"] = os.environ.get("PRECIOS_PASS", CFG["clave"])


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


# ---------------------------------------------------------------- página de precios
def abrir_app(ctx):
    pg = ctx.new_page()
    pg.goto(CFG["url"], wait_until="domcontentloaded")
    pg.wait_for_function("document.getElementById('ppLogin') !== null", timeout=60000)
    pg.wait_for_timeout(2500)
    if pg.locator("#ppLogin").is_visible():
        if not CFG["clave"]:
            raise SystemExit("Falta la contraseña: ponla en config.json (\"clave\") o en la variable PRECIOS_PASS.")
        pg.fill("#ppUser", CFG["usuario"]); pg.fill("#ppPass", CFG["clave"])
        pg.check("#ppRec")
        pg.click("#ppGo")
        pg.wait_for_selector("#ppLogin", state="hidden", timeout=60000)
        log("Sesión iniciada")
    # espera a que carguen los datos (la primera vez descarga la base completa)
    pg.wait_for_function("document.querySelector('#dataMeta') && document.querySelector('#dataMeta').textContent.trim().length > 0", timeout=300000)
    return pg


def archivos_nuevos():
    carpeta = Path(CFG["carpeta_excel"]); carpeta.mkdir(parents=True, exist_ok=True)
    reg = AQUI / "procesados.json"
    hechos = json.loads(reg.read_text(encoding="utf-8")) if reg.exists() else {}
    nuevos = []
    for f in sorted(carpeta.glob("*.xls*"), key=lambda p: p.stat().st_mtime):
        if f.name.startswith("~$"):
            continue
        clave = f"{f.name}|{int(f.stat().st_mtime)}|{f.stat().st_size}"
        if clave not in hechos:
            nuevos.append((f, clave))
    return nuevos, hechos, reg


def subir(ctx, visible=False):
    nuevos, hechos, reg = archivos_nuevos()
    if not nuevos:
        log("No hay Excel nuevos en", CFG["carpeta_excel"]); return True
    pg = abrir_app(ctx)
    ok_total = True
    for f, clave in nuevos:
        log("Subiendo", f.name)
        pg.click("#tab-cargas")
        pg.set_input_files("#file", str(f))
        boton = pg.get_by_role("button", name=re.compile(r"^Guardar"))
        try:
            pg.wait_for_function("""() => { const b=[...document.querySelectorAll('#p-cargas button')].find(x=>/^Guardar/.test(x.textContent)); return b && !b.disabled; }""", timeout=240000)
        except PWTimeout:
            err = pg.locator("#p-cargas .note.err").first
            log("  No se pudo leer el archivo:", err.inner_text() if err.count() else "sin detalle"); ok_total = False; continue
        boton.first.click()
        try:
            pg.wait_for_selector("#p-cargas .note.ok, #p-cargas .note.err", timeout=900000)
        except PWTimeout:
            log("  Tiempo agotado guardando", f.name); ok_total = False; continue
        if pg.locator("#p-cargas .note.err").count():
            log("  ERROR:", pg.locator("#p-cargas .note.err").first.inner_text()); ok_total = False; continue
        log("  ", pg.locator("#p-cargas .note.ok").first.inner_text().replace("\n", " ")[:200])
        hechos[clave] = time.strftime("%Y-%m-%d %H:%M")
        reg.write_text(json.dumps(hechos, ensure_ascii=False, indent=1), encoding="utf-8")
        pg.click("#p-cargas button:has-text('Cerrar')") if pg.locator("#p-cargas button:has-text('Cerrar')").count() else None
    pg.close()
    return ok_total


def lista_faltantes(texto):
    m = re.search(r"te faltan\):\s*(.+?)\.\s*$", texto.strip())
    if not m:
        return []
    return [x.strip() for x in m.group(1).split(",") if x.strip()]


def une(nombres):
    return nombres[0] if len(nombres) == 1 else ", ".join(nombres[:-1]) + " y " + nombres[-1]


def preparar_auditoria(pg):
    pg.click("#tab-aud")
    pg.get_by_role("button", name="Último día").click()
    pg.wait_for_selector("#audNote p", timeout=120000)
    pg.wait_for_timeout(6000)  # tras «Último día» los datos pueden refrescarse unos segundos después
    pg.wait_for_selector("#audNote p", timeout=60000)


def auditoria(ctx, simular=False, sin_whatsapp=False):
    pg = abrir_app(ctx)
    preparar_auditoria(pg)
    nota = pg.locator("#audNote p").first.inner_text()
    faltan = lista_faltantes(nota)
    png = AQUI / "auditoria.png"
    pg.locator("#audCard1").screenshot(path=str(png))
    pg.close()
    if not faltan:
        log("La auditoría no marca subcadenas sin encuestas: no se envía nada.", "|", nota.strip()); return True
    caption = "@all Nos faltan encuestas de: " + une(faltan) + "."
    log("Imagen guardada en", png, "| Texto:", caption)
    if sin_whatsapp:
        return True
    enviar_imagen_grupo(ctx, CFG["grupo_auditoria"], png, caption, simular)
    return True


# ---------------------------------------------------------------- WhatsApp Web
def abrir_whatsapp(ctx):
    wa = ctx.new_page()
    wa.goto("https://web.whatsapp.com/", wait_until="domcontentloaded")
    log("Esperando WhatsApp Web… (la primera vez escanea el código QR con tu teléfono)")
    wa.wait_for_selector("#pane-side, [data-testid='chat-list'], div[role='grid']", timeout=300000)
    wa.wait_for_timeout(2000)
    return wa


def enviar_imagen_grupo(ctx, grupo, png, caption, simular):
    wa = abrir_whatsapp(ctx)
    caja = wa.locator("div[contenteditable='true'][role='textbox']").first
    buscar = wa.locator("[aria-label*='Buscar' i], [aria-label*='Search' i]").locator("visible=true").first
    buscar.click(); wa.keyboard.type(grupo, delay=40); wa.wait_for_timeout(1500)
    wa.locator(f"span[title='{grupo}']").first.click(); wa.wait_for_timeout(1200)
    wa.locator("[data-icon='plus'], [data-icon='attach-menu-plus'], [aria-label='Adjuntar'], [aria-label='Attach']").first.click()
    with wa.expect_file_chooser() as fc:
        wa.locator("li:has-text('Fotos'), li:has-text('Photos'), [aria-label*='Fotos' i], [aria-label*='Photos' i]").first.click()
    fc.value.set_files(str(png))
    wa.wait_for_timeout(2000)
    comentario = wa.locator("div[contenteditable='true'][aria-label*='comentario' i], div[contenteditable='true'][aria-label*='caption' i], div[contenteditable='true'][aria-label*='mensaje' i]").last
    comentario.click()
    wa.keyboard.type("@all", delay=60); wa.wait_for_timeout(1200)
    wa.keyboard.press("Enter")  # elige «@all» del menú de menciones si aparece
    wa.keyboard.type(" " + caption.replace("@all", "", 1).strip(), delay=25)
    if simular:
        log("SIMULACIÓN: el mensaje quedó escrito; revísalo en la ventana (se cierra en 60 s).")
        wa.wait_for_timeout(60000); wa.close(); return
    wa.locator("[data-icon='send'], [aria-label='Enviar'], [aria-label='Send']").last.click()
    wa.wait_for_timeout(5000)
    log("Auditoría enviada a", grupo)
    wa.close()


def enviar_texto(wa, telefono, texto):
    from urllib.parse import quote
    wa.goto(f"https://web.whatsapp.com/send?phone={telefono}&text={quote(texto)}", wait_until="domcontentloaded")
    wa.wait_for_selector("div[contenteditable='true'][role='textbox']", timeout=120000)
    wa.wait_for_timeout(2500)
    if wa.locator("text=/número de teléfono compartido a través de url no es válido|phone number shared via url is invalid/i").count():
        return False
    wa.keyboard.press("Enter")
    wa.wait_for_timeout(2500)
    return True


# ---------------------------------------------------------------- mercaderistas
RE_MSG = re.compile(r"^Hola\s+(.*?),\s+falta la foto del precio de\s+(.*?)\s+\(\$([\d.,]+)\)\s+en\s+(.*?)\.\s+¿Puedes tomarla\?$", re.S)


def pendientes_por_asesor(pg):
    pg.click("#tab-aud")
    pg.get_by_role("button", name="Último día").click()
    pg.wait_for_selector("#audSf a[href*='wa.me']", timeout=120000)
    pg.wait_for_timeout(5000)
    from urllib.parse import urlparse, parse_qs, unquote
    por = {}
    for href in pg.eval_on_selector_all("#audSf a[href*='wa.me']", "els => els.map(e => e.href)"):
        u = urlparse(href); tel = u.path.strip("/"); txt = unquote(parse_qs(u.query).get("text", [""])[0])
        m = RE_MSG.match(txt)
        if not m:
            continue
        nom, sku, precio, pdv = m.groups()
        d = por.setdefault(tel, {"nombre": nom.split()[-1].capitalize() if nom.split() else nom, "items": []})  # igual que la página: último nombre
        if (sku, pdv) not in [(i[0], i[2]) for i in d["items"]]:
            d["items"].append((sku, precio, pdv))
    return por


def mensaje_asesor(nombre, items):
    n = len(items)
    cab = f"Hola {nombre} te saluda david, ¿me ayudas a levantar la encuesta de precio de " + ("este producto" if n == 1 else f"estos {n} productos") + " en involves?"
    return cab + "\n" + "\n".join(f"• {s} (${p}) en {pdv}" for s, p, pdv in items) + "\nGracias."


def mercaderista(ctx, enviar=False):
    pg = abrir_app(ctx)
    por = pendientes_por_asesor(pg)
    pg.close()
    if not por:
        log("No hay precios por recuperar con asesor y teléfono."); return True
    cola = list(por.items())[: int(CFG["max_mensajes"])]
    log(f"{len(por)} asesor(es) con precios sin foto; se procesan {len(cola)}.")
    wa = abrir_whatsapp(ctx) if enviar else None
    for tel, d in cola:
        txt = mensaje_asesor(d["nombre"], d["items"])
        if not enviar:
            log(f"[SIMULACIÓN] a +{tel}:\n{txt}\n"); continue
        ok = enviar_texto(wa, tel, txt)
        log(("Enviado a +" if ok else "NO se pudo enviar a +") + tel + f" ({d['nombre']})")
        time.sleep(random.uniform(float(CFG["pausa_min_s"]), float(CFG["pausa_max_s"])))
    if wa:
        wa.close()
    return True


# ---------------------------------------------------------------- principal
def main():
    ap = argparse.ArgumentParser(description="Automatización de precios y promociones")
    ap.add_argument("accion", choices=["subir", "auditoria", "mercaderista", "todo"])
    ap.add_argument("--simular", action="store_true"); ap.add_argument("--enviar", action="store_true")
    ap.add_argument("--visible", action="store_true"); ap.add_argument("--mercaderista", action="store_true")
    ap.add_argument("--sin-whatsapp", action="store_true", help="solo para pruebas: no abre WhatsApp")
    a = ap.parse_args()
    cargar_config()
    necesita_wa = not a.sin_whatsapp and (a.accion in ("auditoria", "todo") or (a.accion == "mercaderista" and a.enviar))
    with sync_playwright() as p:
        # un perfil propio guarda el inicio de sesión de la página y de WhatsApp Web
        extra = {"executable_path": CFG["chrome_exe"]} if CFG.get("chrome_exe") else {"channel": "chrome"}  # usa tu Google Chrome instalado
        ctx = p.chromium.launch_persistent_context(str(AQUI / "perfil"), headless=not (a.visible or necesita_wa),
                                                   viewport={"width": 1400, "height": 900}, accept_downloads=True, **extra)
        try:
            ok = True
            if a.accion in ("subir", "todo"):
                ok = subir(ctx) and ok
            if a.accion in ("auditoria", "todo"):
                ok = auditoria(ctx, a.simular, a.sin_whatsapp) and ok
            if a.accion == "mercaderista" or (a.accion == "todo" and a.mercaderista):
                ok = mercaderista(ctx, a.enviar) and ok
        finally:
            ctx.close()
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
