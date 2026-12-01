import atexit
import json
import os
import shutil
import subprocess
import tempfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PORT = int(os.environ.get("PORT", 8000))

PYTHON_SHIM = r'''
import json as _gv_json, atexit as _gv_atexit

_gv_nodes = {}
_gv_edges = []
_gv_directed = False

def set_directed(val):
    global _gv_directed
    _gv_directed = bool(val)

def _gv_ensure_node(lbl):
    key = str(lbl).strip()
    if not key:
        return None
    if key not in _gv_nodes:
        _gv_nodes[key] = {"id": len(_gv_nodes) + 1, "label": key}
    return _gv_nodes[key]["id"]

def add_node(lbl):
    _gv_ensure_node(lbl)

def add_edge(u, v, w=None):
    uid = _gv_ensure_node(u)
    vid = _gv_ensure_node(v)
    if uid and vid:
        _gv_edges.append({"u": uid, "v": vid, "weight": float(w) if w is not None and w != "" else None})

def _gv_emit():
    if not _gv_nodes:
        for var_name in ("graph", "adj", "g"):
            obj = globals().get(var_name)
            if isinstance(obj, dict) and obj:
                seen = set()
                for u, nbrs in obj.items():
                    uid = _gv_ensure_node(u)
                    if isinstance(nbrs, (list, tuple, set)):
                        for item in nbrs:
                            v, w = (item[0], item[1]) if isinstance(item, (list, tuple)) and len(item) >= 2 else (item, None)
                            vid = _gv_ensure_node(v)
                            if uid and vid:
                                if not _gv_directed:
                                    pair = (min(uid, vid), max(uid, vid))
                                    if pair in seen:
                                        continue
                                    seen.add(pair)
                                _gv_edges.append({"u": uid, "v": vid, "weight": float(w) if w is not None else None})
                    elif isinstance(nbrs, dict):
                        for v, w in nbrs.items():
                            vid = _gv_ensure_node(v)
                            if uid and vid:
                                if not _gv_directed:
                                    pair = (min(uid, vid), max(uid, vid))
                                    if pair in seen:
                                        continue
                                    seen.add(pair)
                                _gv_edges.append({"u": uid, "v": vid, "weight": float(w) if w is not None else None})
                break
    if _gv_nodes:
        payload = {"nodes": list(_gv_nodes.values()), "edges": _gv_edges, "directed": _gv_directed}
        print("\n__GRAPH_JSON__:" + _gv_json.dumps(payload))

_gv_atexit.register(_gv_emit)
'''


class GraphHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def _send_json(self, status, data):
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/health":
            self._send_json(200, {
                "ok": True,
                "python": True,
                "cpp": shutil.which("g++") is not None
            })
            return
        super().do_GET()

    def do_POST(self):
        if self.path != "/api/run":
            self._send_json(404, {"error": "Not found"})
            return

        length = int(self.headers.get("Content-Length", 0))
        try:
            req = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            self._send_json(400, {"error": "Invalid JSON"})
            return

        lang = req.get("lang", "python")
        code = req.get("code", "")
        stdin_data = req.get("stdin", "")

        tmpdir = tempfile.mkdtemp(prefix="gv_run_")
        try:
            if lang == "python":
                script_path = os.path.join(tmpdir, "main.py")
                with open(script_path, "w", encoding="utf-8") as f:
                    f.write(PYTHON_SHIM + "\n" + code)

                proc = subprocess.run(
                    ["python", "-u", script_path],
                    input=stdin_data,
                    capture_output=True,
                    text=True,
                    timeout=5,
                    cwd=tmpdir,
                )
                stdout = proc.stdout or ""
                graph_data = None
                marker = "\n__GRAPH_JSON__:"
                if marker in stdout:
                    parts = stdout.split(marker, 1)
                    stdout = parts[0]
                    try:
                        graph_data = json.loads(parts[1].strip())
                    except Exception:
                        pass
                elif stdout.startswith("__GRAPH_JSON__:"):
                    try:
                        graph_data = json.loads(stdout[len("__GRAPH_JSON__:"):].strip())
                        stdout = ""
                    except Exception:
                        pass

                self._send_json(200, {
                    "stdout": stdout,
                    "stderr": proc.stderr or "",
                    "exitCode": proc.returncode,
                    "graph": graph_data,
                })
            elif lang == "cpp":
                if not shutil.which("g++"):
                    self._send_json(200, {"stdout": "", "stderr": "g++ tidak ditemukan di PATH.", "exitCode": 1, "graph": None})
                    return

                cpp_path = os.path.join(tmpdir, "main.cpp")
                exe_path = os.path.join(tmpdir, "main.exe" if os.name == "nt" else "main")
                with open(cpp_path, "w", encoding="utf-8") as f:
                    f.write(code)

                comp = subprocess.run(
                    ["g++", "-O2", "-std=c++17", cpp_path, "-o", exe_path],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    cwd=tmpdir,
                )
                if comp.returncode != 0:
                    self._send_json(200, {
                        "stdout": "",
                        "stderr": comp.stderr or "Compilation failed.",
                        "exitCode": comp.returncode,
                        "graph": None,
                    })
                    return

                proc = subprocess.run(
                    [exe_path],
                    input=stdin_data,
                    capture_output=True,
                    text=True,
                    timeout=5,
                    cwd=tmpdir,
                )
                self._send_json(200, {
                    "stdout": proc.stdout or "",
                    "stderr": proc.stderr or "",
                    "exitCode": proc.returncode,
                    "graph": None,
                })
            else:
                self._send_json(400, {"error": f"Unsupported lang: {lang}"})
        except subprocess.TimeoutExpired:
            self._send_json(200, {"stdout": "", "stderr": "Time Limit Exceeded (5s).", "exitCode": 124, "graph": None})
        except Exception as e:
            self._send_json(500, {"stdout": "", "stderr": str(e), "exitCode": 1, "graph": None})
        finally:
            shutil.rmtree(tmpdir, ignore_errors=True)


if __name__ == "__main__":
    print(f"Graph Visualizer Backend running at http://localhost:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), GraphHandler).serve_forever()
