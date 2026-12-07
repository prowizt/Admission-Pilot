"""
[서버 화면 보기] run_servers.py 가 남기는 logs/run_servers.log 를 따라 읽어 터미널에 실시간으로 보여 줌.
- VS Code 터미널용 (.vscode/tasks.json 이 폴더를 열 때 자동 실행).
- 시작할 때 서버(8000·5175·5176)가 **모두 꺼져 있으면 자동으로 켬** (2026-11-11, PC 재시작 뒤 대비).
  Windows(WMI)에 맡겨 띄우므로 VS Code 를 꺼도 서버는 계속 돎. 일부만 켜져 있으면 겹치지 않게 켜지 않고 안내만.
- 그 밖에는 서버를 끄거나 재시작하지 않고 **읽기만** 함. Ctrl+C 로 닫아도 서버는 계속 돎.
- 파일을 매번 잠깐 열었다 닫으며 읽음 → run_servers.py 가 재시작 때 로그 파일 이름을 바꾸는 것을 막지 않음.
- 서버가 다시 시작돼 로그 파일이 새로 생기면(크기가 줄거나 첫 줄이 달라짐) 새 기록을 처음부터 보여 줌.
"""
import os
import socket
import subprocess
import sys
import threading
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
LOG = os.path.join(ROOT, "logs", "run_servers.log")
PORTS = [(8000, "백엔드"), (5175, "교직원 대시보드"), (5176, "학생 웹")]
READY_WAIT_SEC = 120  # 자동으로 켠 뒤 '준비됨'을 기다리는 최대 시간
SHOW_LAST_LINES = 300  # 처음 켤 때 보여 줄 최근 줄 수
POLL_SEC = 0.5
COLORS = {"[BACKEND]": "\033[91m", "[FRONTEND]": "\033[92m", "[STUDENT]": "\033[96m"}
RESET = "\033[0m"


def colorize(line):
    for tag, color in COLORS.items():
        if line.startswith(tag):
            return color + tag + RESET + line[len(tag):]
    return line


def port_open(port):
    try:
        with socket.create_connection(("localhost", port), timeout=0.5):
            return True
    except OSError:
        return False


def launch_servers():
    """CLAUDE.md 의 WMI 명령과 같은 방식으로 run_servers.py 를 띄움 (VS Code 밖 프로세스 → VS Code 를 꺼도 유지)"""
    py = sys.executable
    ps = ("$si=New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ShowWindow=[uint16]7}; "
          "$r=Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments "
          f"@{{CommandLine='\"{py}\" run_servers.py'; CurrentDirectory='{ROOT}'; ProcessStartupInformation=$si}}; "
          "$r.ReturnValue")
    try:
        out = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", ps],
                             capture_output=True, text=True, timeout=60)
        return out.stdout.strip().splitlines()[-1:] == ["0"]
    except Exception as e:
        print(f"[서버 화면] 자동 켜기 실패: {e}")
        return False


def report_ready():
    """자동으로 켠 뒤 서버마다 준비되면 한 줄씩 알림"""
    left = dict(PORTS)
    deadline = time.time() + READY_WAIT_SEC
    while left and time.time() < deadline:
        for port in list(left):
            if port_open(port):
                print(f"\033[93m[서버 화면] ✅ {left.pop(port)} 준비됨 (포트 {port})\033[0m", flush=True)
        time.sleep(1)
    if left:
        names = ", ".join(f"{n}({p})" for p, n in left.items())
        print(f"\033[93m[서버 화면] ⚠ {READY_WAIT_SEC}초가 지나도 안 켜짐: {names} — 위 로그의 오류를 Claude 에게 보여 주세요\033[0m", flush=True)
    else:
        print("\033[93m[서버 화면] 서버 3개 모두 켜졌습니다.\033[0m", flush=True)


def ensure_servers():
    """서버가 모두 꺼져 있으면 켬. 켰으면 True (→ 옛 로그를 건너뛰고 새 로그를 처음부터 보여 줌)"""
    opened = [p for p, _ in PORTS if port_open(p)]
    if len(opened) == len(PORTS):
        return False
    if opened:
        off = ", ".join(f"{n}({p})" for p, n in PORTS if p not in opened)
        print(f"\033[93m[서버 화면] ⚠ 일부 서버만 꺼져 있습니다: {off} — 겹치지 않게 자동으로 켜지 않습니다. Claude 에게 재시작을 부탁하세요.\033[0m")
        return False
    print("\033[93m[서버 화면] 서버가 꺼져 있어 자동으로 켭니다...\033[0m", flush=True)
    if not launch_servers():
        print("\033[93m[서버 화면] ⚠ 서버를 켜지 못했습니다. Claude 에게 서버 켜기를 부탁하세요.\033[0m")
        return False
    threading.Thread(target=report_ready, daemon=True).start()
    return True


def read_from(pos):
    with open(LOG, "rb") as f:
        head = f.read(200)
        f.seek(pos)
        data = f.read()
        return head, data, f.tell()


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    if sys.platform == "win32":
        os.system("")  # Windows 콘솔 색상(ANSI) 켜기

    print("=" * 60)
    print(" [서버 화면] logs/run_servers.log 를 실시간으로 보여 줍니다")
    print(" * 서버가 모두 꺼져 있으면 자동으로 켭니다. 끄기·재시작은 Claude 에게 말해 주세요.")
    print(" * 이 창을 닫아도 서버는 계속 돕니다.")
    print("=" * 60)

    try:
        old_id = os.stat(LOG).st_ino  # 파일 고유번호: run_servers 가 옛 로그 이름을 바꾸고 새로 만들면 달라짐
    except OSError:
        old_id = None
    first = True
    if ensure_servers():
        # 자동으로 켰으면 옛 기록은 건너뛰고, 새 로그 파일이 생기는 대로 처음부터 바로 보여 줌
        first = False
        deadline = time.time() + 30
        while time.time() < deadline:
            try:
                if os.stat(LOG).st_ino != old_id:
                    break
            except OSError:
                pass
            time.sleep(0.2)

    pos, head, buf, waiting = 0, None, b"", False
    while True:
        try:
            size = os.path.getsize(LOG)
            if head is not None and size < pos:
                raise ValueError("rotated")
            new_head, data, new_pos = read_from(pos)
            if head is not None and new_head[:len(head)] != head[:len(new_head)]:
                raise ValueError("rotated")
        except FileNotFoundError:
            if not waiting:
                print("[서버 화면] 아직 서버 기록이 없습니다. 서버가 시작되면 여기에 나옵니다...")
                waiting = True
            time.sleep(POLL_SEC)
            continue
        except ValueError:
            print("\n" + "=" * 20 + " 서버가 다시 시작됨 " + "=" * 20)
            pos, head, buf = 0, None, b""
            continue
        except OSError:
            time.sleep(POLL_SEC)  # 서버가 파일을 바꾸는 순간 — 다음에 다시 읽음
            continue

        waiting = False
        if head is None or len(head) < 200:
            head = new_head
        if data:
            pos = new_pos
            lines = (buf + data).split(b"\n")
            buf = lines.pop()
            if first:
                lines = lines[-SHOW_LAST_LINES:]
            for raw in lines:
                print(colorize(raw.decode("utf-8", errors="replace").rstrip("\r")))
            sys.stdout.flush()
        first = False
        time.sleep(POLL_SEC)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\n[서버 화면] 보기를 닫았습니다. (서버는 계속 돌고 있습니다)")
