import json
import os
import re
import socket
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

BASE_DIR = Path(__file__).resolve().parent
HTML_FILE = BASE_DIR / "index.html"
DATA_FILE = BASE_DIR / "dados.json"

# Pasta onde ficam as subpastas dos clientes
CLIENTS_DIR = Path(r"C:\Users\ivans\Desktop\TRABALHOS DO DIA")
PORT = int(os.environ.get("PORT", "8080"))

# Sincronização online com o Supabase (usada pelo app no GitHub Pages e celular)
SUPABASE_URL = os.environ.get(
    "SUPABASE_URL", "https://rlijyeaqzsiqaurfqcnj.supabase.co"
).rstrip("/")
SUPABASE_KEY = os.environ.get(
    "SUPABASE_KEY", "sb_publishable_sMxGQN7_8-ANPbHoQEsAiQ_fs3P6p7G"
)
SUPABASE_TABLE = "atendimentos"
_sync_lock = threading.Lock()

DEFAULT_SETTINGS = {
    "template": "{servico} - {pasta}",
    "labels": {
        "art": "Arte nova",
        "alt": "Alteração",
        "base": "Base",
    },
}


def get_local_ip() -> str:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"


def list_client_folders() -> list[dict]:
    if not CLIENTS_DIR.exists():
        return []
    folders = []
    for entry in CLIENTS_DIR.iterdir():
        if entry.is_dir():
            try:
                mtime = entry.stat().st_mtime
            except OSError:
                mtime = 0
            folders.append({"name": entry.name, "mtime": mtime})
    # Mais recentes primeiro
    folders.sort(key=lambda f: f["mtime"], reverse=True)
    return folders


def load_data() -> dict:
    if DATA_FILE.exists():
        try:
            data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                data.setdefault("items", [])
                data.setdefault("settings", DEFAULT_SETTINGS)
                return data
        except Exception:
            pass
    return {"items": [], "settings": DEFAULT_SETTINGS}


def save_data(data: dict) -> None:
    DATA_FILE.write_text(
        json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def sync_folders_into_data(data: dict) -> tuple[dict, int]:
    items = data.get("items", [])
    existing_by_name = {i["name"].lower(): i for i in items}
    folders = list_client_folders()
    added = 0

    for f in folders:
        key = f["name"].lower()
        if key in existing_by_name:
            existing_by_name[key]["existsInFolder"] = True
        else:
            item = {
                "id": f"dir_{int(time.time() * 1000)}_{added}",
                "name": f["name"],
                "service": None,
                "done": False,
                "createdAt": int(f["mtime"] * 1000) if f["mtime"] else int(time.time() * 1000),
                "existsInFolder": True,
            }
            items.insert(0, item)
            existing_by_name[key] = item
            added += 1

    # Ordena pendentes mais recentes primeiro (preservando dados já salvos)
    folder_names = {f["name"].lower() for f in folders}
    for item in items:
        item["existsInFolder"] = item["name"].lower() in folder_names

    data["items"] = items
    return data, added


def sanitize_folder_part(value: str) -> str:
    text = re.sub(r"[\r\n\t]+", " ", str(value or ""))
    text = re.sub(r'[<>:"/\\|?*]+', "", text)
    text = re.sub(r"\s+", " ", text).strip().rstrip(".")
    return text


def build_folder_name(body: dict) -> tuple[str, str]:
    raw_name = sanitize_folder_part(body.get("name", ""))
    raw_ticket = sanitize_folder_part(body.get("ticketId", ""))
    raw_wa = re.sub(r"\D+", "", str(body.get("whatsapp", ""))) or sanitize_folder_part(
        body.get("whatsapp", "")
    )
    parts = [p for p in (raw_name, raw_ticket, raw_wa) if p]
    if parts:
        return " - ".join(parts), raw_ticket
    fallback = sanitize_folder_part(body.get("folderName", ""))
    return fallback, raw_ticket


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return  # mantém o console limpo

    def _add_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def do_OPTIONS(self):
        self.send_response(204)
        self._add_cors_headers()
        self.end_headers()

    def _send_json(self, payload: dict, status: int = 200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._add_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path in ("/", "/index.html"):
            content = HTML_FILE.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)
            return

        static_map = {
            "/styles.css": ("styles.css", "text/css; charset=utf-8"),
            "/app.js": ("app.js", "application/javascript; charset=utf-8"),
            "/enhancements.js": ("enhancements.js", "application/javascript; charset=utf-8"),
        }
        if parsed.path in static_map:
            fname, ctype = static_map[parsed.path]
            fpath = BASE_DIR / fname
            if fpath.exists():
                content = fpath.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(content)))
                self.end_headers()
                self.wfile.write(content)
                return

        if parsed.path == "/api/health":
            self._send_json(
                {
                    "ok": True,
                    "clientsDir": str(CLIENTS_DIR),
                    "dirExists": CLIENTS_DIR.exists(),
                }
            )
            return

        if parsed.path == "/api/state":
            data = load_data()
            data, added = sync_folders_into_data(data)
            save_data(data)
            self._send_json(
                {
                    "ok": True,
                    "clientsDir": str(CLIENTS_DIR),
                    "dirExists": CLIENTS_DIR.exists(),
                    "added": added,
                    "items": data["items"],
                    "settings": data["settings"],
                }
            )
            return

        self._send_json({"ok": False, "error": "Not found"}, 404)

    def do_POST(self):
        parsed = urlparse(self.path)
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            body = json.loads(raw.decode("utf-8"))
        except Exception:
            self._send_json({"ok": False, "error": "JSON inválido"}, 400)
            return

        if parsed.path == "/api/save":
            data = load_data()
            if "items" in body and isinstance(body["items"], list):
                data["items"] = body["items"]
            if "settings" in body and isinstance(body["settings"], dict):
                data["settings"] = body["settings"]
            save_data(data)
            self._send_json({"ok": True})
            return

        if parsed.path == "/api/create-folder":
            folder_name, ticket_id = build_folder_name(body)
            if not folder_name:
                self._send_json({"ok": False, "error": "Dados insuficientes para criar a pasta."}, 400)
                return

            if not CLIENTS_DIR.exists():
                self._send_json({"ok": False, "error": f"Pasta base não encontrada: {CLIENTS_DIR}"}, 404)
                return

            final_name, created = ensure_client_folder(folder_name, ticket_id)
            data = load_data()
            data, _ = sync_folders_into_data(data)
            save_data(data)
            pushed = sync_new_folders_to_supabase(verbose=True)

            self._send_json(
                {
                    "ok": True,
                    "created": created,
                    "folderName": final_name,
                    "supabaseSynced": pushed,
                    "items": data["items"],
                }
            )
            return

        if parsed.path == "/api/analyze-order":
            folder_name, ticket_id = build_folder_name(body)
            if not folder_name:
                self._send_json({"ok": False, "error": "Dados insuficientes do cliente."}, 400)
                return

            if not CLIENTS_DIR.exists():
                self._send_json({"ok": False, "error": f"Pasta base não encontrada: {CLIENTS_DIR}"}, 404)
                return

            final_name, created = ensure_client_folder(folder_name, ticket_id)
            target_dir = CLIENTS_DIR / final_name

            messages = body.get("messages") or []
            if not isinstance(messages, list):
                messages = [str(messages)]
            messages = [str(m).strip() for m in messages if str(m).strip()]

            image_urls = body.get("imageUrls") or []
            if not isinstance(image_urls, list):
                image_urls = []
            image_urls = [str(u).strip() for u in image_urls if str(u).strip()]

            page_url = str(body.get("pageUrl", "")).strip()
            client_name = sanitize_folder_part(body.get("name", "")) or final_name
            whatsapp = re.sub(r"\D+", "", str(body.get("whatsapp", ""))) or "-"

            briefing_md, prompt_text = build_briefing_and_prompt(
                client_name=client_name,
                ticket_id=ticket_id or "-",
                whatsapp=whatsapp,
                folder_name=final_name,
                page_url=page_url,
                messages=messages,
                image_urls=image_urls,
            )

            briefing_path = target_dir / "briefing.md"
            briefing_path.write_text(briefing_md, encoding="utf-8")

            conv_result = try_create_antigravity_conversation(
                title=f"Camisa - {client_name}" + (f" ({ticket_id})" if ticket_id else ""),
                prompt_text=prompt_text,
            )

            data = load_data()
            data, _ = sync_folders_into_data(data)
            save_data(data)
            pushed = sync_new_folders_to_supabase(verbose=True)

            self._send_json(
                {
                    "ok": True,
                    "created": created,
                    "folderName": final_name,
                    "briefingPath": str(briefing_path),
                    "promptText": prompt_text,
                    "supabaseSynced": pushed,
                    "conversationCreated": conv_result.get("created", False),
                    "conversationId": conv_result.get("conversationId"),
                    "conversationError": conv_result.get("error"),
                }
            )
            return

        self._send_json({"ok": False, "error": "Not found"}, 404)


def ensure_client_folder(folder_name: str, ticket_id: str) -> tuple[str, bool]:
    existing_match = None
    for entry in CLIENTS_DIR.iterdir():
        if not entry.is_dir():
            continue
        if entry.name.lower() == folder_name.lower():
            existing_match = entry.name
            break
        if ticket_id and ticket_id.lower() in entry.name.lower():
            existing_match = entry.name
            break

    if existing_match:
        return existing_match, False

    (CLIENTS_DIR / folder_name).mkdir(parents=True, exist_ok=True)
    return folder_name, True


def build_briefing_and_prompt(
    client_name: str,
    ticket_id: str,
    whatsapp: str,
    folder_name: str,
    page_url: str,
    messages: list[str],
    image_urls: list[str],
) -> tuple[str, str]:
    now_str = datetime.now().strftime("%d/%m/%Y %H:%M")
    folder_path = str(CLIENTS_DIR / folder_name)

    msg_block = "\n".join(f"- {m}" for m in messages) if messages else "- (Nenhuma mensagem de texto capturada)"
    img_block = "\n".join(f"- {u}" for u in image_urls) if image_urls else "- (Nenhuma imagem de referência capturada)"

    briefing_md = f"""# Briefing - {client_name}

- **Pasta:** `{folder_path}`
- **Atendimento (NS):** `{ticket_id}`
- **WhatsApp:** `{whatsapp}`
- **Capturado em:** {now_str}
- **Origem:** {page_url or "-"}

## Mensagens capturadas
{msg_block}

## Imagens / referências detectadas
{img_block}

## Checklist de produção (camisas)
- [ ] Modelo / gola / corte / tecido
- [ ] Cores principais e detalhes
- [ ] Escudo / logos / patrocinadores
- [ ] Nomes e números dos atletas nas costas
- [ ] Grade de tamanhos e quantidades
- [ ] Prazo de entrega
- [ ] Dúvidas pendentes para confirmar com o cliente
"""

    prompt_text = f"""Analise este pedido de camisa do cliente **{client_name}** e organize o projeto para produção.

Dados do atendimento:
- Pasta: {folder_path}
- Atendimento (NS): {ticket_id}
- WhatsApp: {whatsapp}

Mensagens capturadas da conversa:
{msg_block}

Imagens / referências detectadas:
{img_block}

Por favor, extraia de forma clara e objetiva:
1. Modelo / tipo de camisa / gola / tecido
2. Cores principais e secundárias
3. Escudos, logos, patrocinadores e textos
4. Lista de nomes e números dos atletas (se houver)
5. Tamanhos e quantidades
6. Prazo ou observações importantes
7. Dúvidas pendentes para confirmar com o cliente antes de finalizar a arte."""

    return briefing_md, prompt_text


def try_create_antigravity_conversation(title: str, prompt_text: str) -> dict:
    # Lê das variáveis de ambiente ou de um arquivo opcional antigravity.json
    ls_addr = os.environ.get("ANTIGRAVITY_LS_ADDRESS", "").strip()
    csrf = os.environ.get("ANTIGRAVITY_CSRF_TOKEN", "").strip()
    project_id = os.environ.get("ANTIGRAVITY_PROJECT_ID", "").strip()

    cfg_file = BASE_DIR / "antigravity.json"
    if (not ls_addr or not csrf) and cfg_file.exists():
        try:
            cfg = json.loads(cfg_file.read_text(encoding="utf-8"))
            ls_addr = ls_addr or str(cfg.get("lsAddress", "")).strip()
            csrf = csrf or str(cfg.get("csrfToken", "")).strip()
            project_id = project_id or str(cfg.get("projectId", "")).strip()
        except Exception:
            pass

    if not ls_addr or not csrf:
        return {"created": False, "error": "ANTIGRAVITY_LS_ADDRESS/CSRF não configurados"}

    payload = {
        "title": title,
        "model": "flash",
        "tags": ["sling-flow", "pedido-camisa"],
        "prompt": [{"text": prompt_text}],
    }
    if project_id:
        payload["projectId"] = project_id

    url = f"http://{ls_addr}/product.v1.ConversationService/CreateConversation"
    req = urllib.request.Request(
        url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Connect-Protocol-Version": "1",
            "x-antigravity-csrf-token": csrf,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            conv_id = (data.get("conversation") or {}).get("id")
            return {"created": True, "conversationId": conv_id}
    except urllib.error.URLError as exc:
        return {"created": False, "error": str(exc)}
    except Exception as exc:
        return {"created": False, "error": str(exc)}


def _supa_headers(extra: dict | None = None) -> dict:
    headers = {
        "apikey": SUPABASE_KEY,
        "Content-Type": "application/json",
    }
    if SUPABASE_KEY.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {SUPABASE_KEY}"
    if extra:
        headers.update(extra)
    return headers


def sync_new_folders_to_supabase(verbose: bool = False) -> int:
    """Envia automaticamente para o Supabase apenas pastas novas (sem sobrescrever status)."""
    if not SUPABASE_URL or not SUPABASE_KEY:
        return 0
    if not _sync_lock.acquire(blocking=False):
        return 0
    try:
        folders = list_client_folders()
        if not folders:
            return 0

        # Busca os nomes já existentes no Supabase para não duplicar nem sobrescrever status
        get_url = f"{SUPABASE_URL}/rest/v1/{SUPABASE_TABLE}?select=id,name"
        req = urllib.request.Request(get_url, headers=_supa_headers(), method="GET")
        with urllib.request.urlopen(req, timeout=10) as resp:
            remote_rows = json.loads(resp.read().decode("utf-8"))
        remote_names = {str(r.get("name", "")).strip().lower() for r in remote_rows if r.get("name")}

        now_ms = int(time.time() * 1000)
        new_rows = []
        for idx, f in enumerate(folders):
            name = f["name"].strip()
            if not name or name.lower() in remote_names:
                continue
            created_ms = int(f["mtime"] * 1000) if f.get("mtime") else now_ms
            new_rows.append(
                {
                    "id": f"dir_{now_ms}_{idx}_{abs(hash(name)) % 10000}",
                    "name": name,
                    "service": None,
                    "done": False,
                    "done_at": None,
                    "closed": False,
                    "closed_at": None,
                    "extended": False,
                    "extended_at": None,
                    "created_at": created_ms,
                    "updated_at": now_ms,
                }
            )

        if not new_rows:
            return 0

        post_url = f"{SUPABASE_URL}/rest/v1/{SUPABASE_TABLE}"
        post_req = urllib.request.Request(
            post_url,
            data=json.dumps(new_rows, ensure_ascii=False).encode("utf-8"),
            headers=_supa_headers({"Prefer": "resolution=merge-duplicates,return=minimal"}),
            method="POST",
        )
        with urllib.request.urlopen(post_req, timeout=10):
            pass

        if verbose:
            for r in new_rows:
                print(f"  [SUPABASE] Nova pasta sincronizada: {r['name']}")
        return len(new_rows)
    except Exception as exc:
        if verbose:
            print(f"  [SUPABASE] Aviso ao sincronizar: {exc}")
        return 0
    finally:
        _sync_lock.release()


def folder_watcher_loop():
    """Monitora TRABALHOS DO DIA a cada 5s e envia pastas novas para o Supabase."""
    while True:
        try:
            data = load_data()
            data, added_local = sync_folders_into_data(data)
            if added_local > 0:
                save_data(data)
            sync_new_folders_to_supabase(verbose=True)
        except Exception as exc:
            print(f"  [WATCHER] Erro: {exc}")
        time.sleep(5)


def main():
    ip = get_local_ip()
    print("=" * 60)
    print("  GERENCIADOR DE ATENDIMENTOS - RODANDO")
    print("=" * 60)
    print(f"  Pasta lida:   {CLIENTS_DIR}")
    print(f"  No PC:        http://localhost:{PORT}")
    print(f"  No celular:   http://{ip}:{PORT}")
    print(f"  Supabase:     {SUPABASE_URL}")
    print("  Monitoramento automático ativo (a cada 5 segundos).")
    print("  Pressione Ctrl+C para encerrar.")
    print("=" * 60)

    # Sincronização inicial + thread de monitoramento contínuo
    pushed = sync_new_folders_to_supabase(verbose=True)
    if pushed == 0:
        print("  [SUPABASE] Todas as pastas atuais já estão sincronizadas.")

    watcher = threading.Thread(target=folder_watcher_loop, daemon=True)
    watcher.start()

    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nEncerrando servidor...")
        server.server_close()


if __name__ == "__main__":
    main()
