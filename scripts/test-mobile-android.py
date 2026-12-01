import http.cookiejar
import json
import os
from pathlib import Path
import re
import shlex
import ssl
import subprocess
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET

PACKAGE = "app.pingchatbr.mobile.preview"
TESTER = os.environ["ALLOWED_EMAILS"]
assert re.fullmatch(r"mobile-owner-[0-9a-f-]+@example\.test", TESTER), "Expected a supported synthetic recipient"
ORIGIN = os.environ["NEXTAUTH_URL"]
assert ORIGIN == "https://localhost:3108", "Expected the isolated HTTPS server"

def shell(*args):
    command = shlex.join(map(str, args))
    result = subprocess.run(["adb", "shell", command], capture_output=True, timeout=25)
    if result.returncode:
        raise RuntimeError(f"Android command failed ({args[0]})")
    return result.stdout.decode()

def ui():
    shell("uiautomator", "dump", "/sdcard/pingchat-ui.xml")
    tree = ET.fromstring(shell("cat", "/sdcard/pingchat-ui.xml"))
    return [node for node in tree.iter("node") if node.get("package") == PACKAGE]

def label(node):
    return node.get("text") or node.get("content-desc") or ""

def wait_for(predicate, description, seconds=50):
    end = time.monotonic() + seconds
    labels = []
    while time.monotonic() < end:
        try:
            nodes = ui()
        except (RuntimeError, ET.ParseError, subprocess.TimeoutExpired):
            time.sleep(1)
            continue
        labels = [label(node) for node in nodes]
        match = next((node for node in nodes if predicate(node)), None)
        if match is not None:
            return match
        time.sleep(1)
    raise AssertionError(f"{description} absent. Current app labels: {labels}")

def named(value):
    return lambda node: label(node) == value

def input_field(node):
    return node.get("class") == "android.widget.EditText"

def tap(node):
    left, top, right, bottom = map(int, re.findall(r"\d+", node.attrib["bounds"]))
    shell("input", "tap", (left + right) // 2, (top + bottom) // 2)

def start_app():
    assert "Status: ok" in shell("am", "start", "-W", "-n", f"{PACKAGE}/.MainActivity")

def force_stop():
    shell("am", "force-stop", PACKAGE)

def ready_dashboard():
    wait_for(named("Mensagens hoje"), "API-powered dashboard")
    wait_for(named("Ajustes"), "signed-in navigation")

def received_link():
    mailbox = Path(os.environ["PING_CHAT_SMOKE_MAILBOX"])
    end = time.monotonic() + 15
    while time.monotonic() < end:
        for line in reversed(mailbox.read_text().splitlines()):
            message = json.loads(line)
            if message["to"] == TESTER:
                match = re.search(r"https://[^\s]+/api/auth/callback/resend\?[^\s]+", message["text"])
                if match and match[0].startswith(ORIGIN + "/api/auth/callback/resend?"):
                    return match[0]
        time.sleep(0.5)
    raise AssertionError("No matching test email was captured")

def follow_callback(link):
    context = ssl.create_default_context(cafile=os.environ["PING_CHAT_SMOKE_CERT"])
    browser = urllib.request.build_opener(
        urllib.request.HTTPSHandler(context=context),
        urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()),
    )
    try:
        with browser.open(link, timeout=30) as response:
            body = response.read().decode()
            assert response.geturl().startswith(ORIGIN + "/api/mobile/auth/complete?")
    except urllib.error.HTTPError as error:
        raise AssertionError(f"HTTPS login callback returned {error.code}") from None
    except OSError as error:
        raise AssertionError(f"HTTPS login callback failed with {type(error).__name__}") from None
    match = re.search(r'href="(pingchatmobile\.preview://auth\?code=[A-Za-z0-9_-]{43})"', body)
    assert match, "No expected preview deep link from the callback"
    return match[1]

def sign_out():
    tap(wait_for(named("Ajustes"), "settings tab"))
    size = re.search(r"(\d+)x(\d+)", shell("wm", "size"))
    assert size, "Android display size unavailable"
    width, height = map(int, size.groups())
    for _ in range(7):
        button = next((node for node in ui() if label(node) == "Sair da conta"), None)
        if button is not None:
            tap(button)
            wait_for(input_field, "login screen after sign-out")
            return
        shell("input", "swipe", width // 2, int(height * .77), width // 2, int(height * .35), 300)
    raise AssertionError("Sign-out button absent")

start_app()
tap(wait_for(input_field, "email field"))
shell("input", "text", TESTER)
shell("input", "keyevent", "KEYCODE_BACK")
tap(wait_for(named("Receber link de acesso"), "request button"))
wait_for(named("Reenviar link"), "native request confirmation")
target = follow_callback(received_link())
print("Auth.js received the Android app request and issued the HTTPS callback.", flush=True)

force_stop()
assert "Status: ok" in shell("am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", target, "-p", PACKAGE)
ready_dashboard()
print("Android opened the app from the cold-start link and loaded the dashboard.", flush=True)

force_stop()
start_app()
ready_dashboard()
print("The session survived a full process restart.", flush=True)

sign_out()
force_stop()
start_app()
wait_for(input_field, "login screen after signing out and restarting")
print("Sign-out persisted across another process restart.", flush=True)
