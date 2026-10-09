"""Local HTTP service and keyboard worker launched by the Electron desktop app."""

import json
import secrets
import sys
import threading

import uvicorn

from app.api import app
from app.replacer import RealtimeTextReplacer
from app.desktop_focus import PasteTarget


class DesktopServer(uvicorn.Server):
    async def startup(self, sockets=None):
        await super().startup(sockets=sockets)
        if self.started:
            port = self.servers[0].sockets[0].getsockname()[1]
            print(json.dumps({"event": "ready", "port": port,
                              "token": app.state.desktop_token}), flush=True)


def read_desktop_commands(server, replacer, paste_target=None):
    paste_target = paste_target or PasteTarget()
    for line in sys.stdin:
        try:
            command = json.loads(line)
            cmd_type = command.get("type")
            if cmd_type == "capture_paste_target":
                success = paste_target.capture()
                print(json.dumps({"event": "paste_target_captured", "requestId": command.get("requestId"),
                                  "success": success}), flush=True)
            elif cmd_type in ("paste", "paste_content", "paste_id"):
                content = command.get("content")
                prompt_id = command.get("id")
                keyword = command.get("keyword")
                success = False
                error = None
                try:
                    if not paste_target.restore():
                        error = "Cannot focus the destination. Click your text field and reopen Quick Search."
                    else:
                        success = replacer.paste_any(content, prompt_id, keyword)
                        if not success:
                            error = "The selected prompt is unavailable."
                except Exception as exc:
                    error = f"Could not insert the prompt: {exc}"
                print(json.dumps({"event": "paste_result", "requestId": command.get("requestId"),
                                  "success": success, "error": error}), flush=True)
            elif cmd_type == "shutdown":
                break
        except (ValueError, TypeError) as exc:
            print(f"Invalid desktop command: {exc}", file=sys.stderr, flush=True)
    server.should_exit = True
    replacer.stop_monitoring()


def main():
    app.state.desktop_token = secrets.token_urlsafe(32)
    paste_target = PasteTarget()

    def show_picker(keyword, prompts):
        paste_target.capture()
        print(json.dumps({"event": "show_picker", "keyword": keyword, "prompts": prompts}), flush=True)

    def prompt_used(prompt_id):
        print(json.dumps({"event": "prompt_used", "id": prompt_id}), flush=True)

    replacer = RealtimeTextReplacer(on_multiple_matches=show_picker, on_prompt_used=prompt_used)
    monitor = threading.Thread(target=replacer.start_monitoring, daemon=True)
    monitor.start()

    config = uvicorn.Config(app, host="127.0.0.1", port=0, log_level="warning")
    server = DesktopServer(config)
    commands = threading.Thread(target=read_desktop_commands,
                                args=(server, replacer, paste_target), daemon=True)
    commands.start()
    try:
        server.run()
    finally:
        replacer.stop_monitoring()


if __name__ == "__main__":
    main()
