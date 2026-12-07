import os
import sys
import subprocess
import threading
import time
import datetime

# 스레드 안전한 통합 로그 출력을 위한 락 및 마지막 로그 출력 타임스탬프 변수
log_lock = threading.Lock()
last_log_time = [0.0]

# Windows 환경에서 한글 및 이모지 입출력 cp949 에러 방지
if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding='utf-8')
        sys.stderr.reconfigure(encoding='utf-8')
        sys.stdin.reconfigure(encoding='utf-8')
    except Exception:
        pass

# Windows 환경에서 ANSI 이스케이프 코드 활성화 (색상 정상 출력 처리)
if sys.platform == "win32":
    try:
        import ctypes
        kernel32 = ctypes.windll.kernel32
        # stdout(-11)과 stderr(-12) 스트림 둘 다 가상 터미널 프로세싱(0x0004)을 켭니다.
        for handle_id in [-11, -12]:
            handle = kernel32.GetStdHandle(handle_id)
            mode = ctypes.c_ulong()
            if kernel32.GetConsoleMode(handle, ctypes.byref(mode)):
                kernel32.SetConsoleMode(handle, mode.value | 0x0004)
    except Exception as e:
        print(f"[경고] Windows 가상 터미널 프로세싱 활성화 실패: {e}")

# 화면 출력을 logs/run_servers.log 에도 똑같이 남김 (Claude 가 서버 창 내용을 읽을 수 있게)
#  - 실행할 때마다 새로 쓰고, 직전 실행 기록은 run_servers.prev.log 로 보관 / 색상 코드는 파일에서 뺌
import re as _re
class _TeeToFile:
    _ansi = _re.compile(r"\x1b\[[0-9;]*m")
    def __init__(self, stream, fh):
        self._stream, self._fh = stream, fh
    def write(self, s):
        self._stream.write(s)
        try:
            self._fh.write(self._ansi.sub("", s))
            self._fh.flush()
        except Exception:
            pass
    def flush(self):
        self._stream.flush()
    def __getattr__(self, name):
        return getattr(self._stream, name)

try:
    _log_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "logs")
    os.makedirs(_log_dir, exist_ok=True)
    _log_path = os.path.join(_log_dir, "run_servers.log")
    if os.path.exists(_log_path):
        for _try in range(10):  # watch_servers.py 가 잠깐 읽는 중이면 조금 기다렸다 다시
            try:
                os.replace(_log_path, os.path.join(_log_dir, "run_servers.prev.log"))
                break
            except PermissionError:
                time.sleep(0.2)
    _log_fh = open(_log_path, "w", encoding="utf-8")
    sys.stdout = _TeeToFile(sys.stdout, _log_fh)
    sys.stderr = _TeeToFile(sys.stderr, _log_fh)
except Exception as e:
    print(f"[경고] 로그 파일 기록 준비 실패: {e}")


def read_output(pipe, prefix):
    global last_log_time
    is_sql_block = False
    try:
        for line in iter(pipe.readline, b''):
            # 엄격한 utf-8 디코딩 시도 (에러 없이 replace 방지하여 cp949 분기 활성화)
            try:
                decoded_line = line.decode('utf-8').rstrip()
            except UnicodeDecodeError:
                decoded_line = line.decode('cp949', errors='replace').rstrip()
            except Exception:
                decoded_line = line.decode('utf-8', errors='replace').rstrip()
                
            # T-SQL 블록 마커 감지
            if "--- T-SQL START ---" in decoded_line:
                is_sql_block = True
                continue
            elif "--- T-SQL END ---" in decoded_line:
                is_sql_block = False
                continue
                
            if is_sql_block:
                # SQL 블록인 경우 접두사 없이 순수 쿼리만 출력 (SSMS 복사용)
                print(decoded_line)
                sys.stdout.flush()
                continue
                
            now = datetime.datetime.now()
            current_timestamp = time.time()
            current_time_full = now.strftime("%Y-%m-%d %H:%M:%S")
            
            with log_lock:
                # 최초 실행 시점 또는 마지막 로그가 기록된 지 1분(60초) 이상 지났을 때만 시간 헤더 출력
                if last_log_time[0] == 0.0 or (current_timestamp - last_log_time[0] >= 60.0):
                    print(f"\n[{current_time_full}]")
                
                # 모든 로그 출력 마다 최종 로그 기록 시각 갱신
                last_log_time[0] = current_timestamp
                
                print(f"{prefix} {decoded_line}")
                sys.stdout.flush()
    except Exception as e:
        print(f"{prefix} [오류] 로그 수신 에러: {e}")
    finally:
        try:
            pipe.close()
        except Exception:
            pass

def listen_for_commands():
    try:
        while True:
            line = sys.stdin.readline()
            if line == "":  # 입력 창이 없음(EOF) → 빈 줄을 계속 읽으며 무한 루프 돌지 않게 종료
                return
            cmd = line.strip().lower()
            if cmd in ['b', 'ㅠ']:
                print("\n[시스템] 백업 명령어 감지! 깃허브 백업(git_push.py)을 새 창에서 시작합니다...")
                root_dir = os.path.dirname(os.path.abspath(__file__))
                # Windows 환경에서 새 터미널 창을 띄워 백업 스크립트를 실행 (입력 충돌 방지)
                subprocess.Popen(["start", "cmd", "/c", sys.executable, "git_push.py"], cwd=root_dir, shell=True)
    except Exception as e:
        print(f"[시스템] 키보드 입력 감지 오류: {e}")

def _kill_tree(proc):
    """프로세스와 그 자식(uvicorn 작업 프로세스, npm(cmd) → node)까지 모두 종료해 포트를 확실히 해제"""
    if proc.poll() is not None:
        return
    try:
        if sys.platform == "win32":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            proc.terminate()
        proc.wait(timeout=3)
    except Exception:
        pass

def start_servers():
    print("==================================================")
    print("🚀 [Admission-Pilot] 통합 서버 기동 스크립트 (통합 로그 모드)")
    print("   * 종료하려면 현재 터미널에서 Ctrl + C를 누르세요.")
    print("==================================================")
    
    root_dir = os.path.dirname(os.path.abspath(__file__))
    backend_dir = os.path.join(root_dir, "backend")
    frontend_dir = os.path.join(root_dir, "frontend")
    student_web_dir = os.path.join(root_dir, "student-web")
    
    # 파이썬 실시간 출력 보장 환경변수 주입
    env = os.environ.copy()
    env["PYTHONUNBUFFERED"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"

    # 자식마다 보이지 않는 별도 콘솔(CREATE_NO_WINDOW)에서 실행 (2026-11-09):
    # uvicorn 자동 재시작(reload)은 Windows 에서 콘솔 전체에 Ctrl+C(CTRL_C_EVENT)를 보내므로,
    # 같은 콘솔이면 run_servers.py·vite 까지 꺼져 버림. CREATE_NEW_PROCESS_GROUP 은 쓰지 않음
    # (그 그룹은 Ctrl+C 처리가 꺼져 reloader 가 작업 프로세스를 재시작하지 못할 수 있음).
    # 대신 이 창의 Ctrl+C 가 자식에게 가지 않으므로 종료는 _kill_tree(taskkill /T)로 함.
    child_flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0

    # 1. 백엔드 FastAPI 서버 실행
    print("[시스템] 백엔드 FastAPI 서버 준비 중...")
    backend_proc = subprocess.Popen(
        [sys.executable, "main.py"],
        cwd=backend_dir,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        env=env,
        creationflags=child_flags
    )
    
    # 2. 프론트엔드 Vite 서버 실행 (Windows 배치파일 기동을 위해 shell=True 사용)
    print("[시스템] 교직원 프론트엔드 서버 준비 중...")
    frontend_proc = subprocess.Popen(
        "npm run dev",
        cwd=frontend_dir,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        shell=True,
        creationflags=child_flags
    )

    # 2.5 학생용 프론트엔드 서버 실행
    print("[시스템] 학생용 프론트엔드 서버 준비 중...")
    student_proc = subprocess.Popen(
        "npm run dev",
        cwd=student_web_dir,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        shell=True,
        creationflags=child_flags
    )
    
    # 3. 실시간 리딩 스레드 구동 (ANSI 컬러 접두사 부여 - 밝은 빨강 / 밝은 초록)
    t_backend = threading.Thread(
        target=read_output, 
        args=(backend_proc.stdout, "\033[91m[BACKEND]\033[0m"), 
        daemon=True
    )
    t_frontend = threading.Thread(
        target=read_output, 
        args=(frontend_proc.stdout, "\033[92m[FRONTEND]\033[0m"), 
        daemon=True
    )
    t_student = threading.Thread(
        target=read_output, 
        args=(student_proc.stdout, "\033[96m[STUDENT]\033[0m"), 
        daemon=True
    )
    t_backend.start()
    t_frontend.start()
    t_student.start()
    
    # 키보드 입력(백업 등) 대기 스레드 시작
    t_cmd = threading.Thread(target=listen_for_commands, daemon=True)
    t_cmd.start()
    
    try:
        # 두 서브프로세스가 동작하는지 주기적으로 핑 점검
        while True:
            time.sleep(1)
            
            if backend_proc.poll() is not None:
                print(f"[경고] 백엔드 프로세스가 비정상 종료되었습니다 (코드: {backend_proc.poll()})")
                break
            if frontend_proc.poll() is not None:
                print(f"[경고] 교직원 프로세스가 비정상 종료되었습니다 (코드: {frontend_proc.poll()})")
                break
            if student_proc.poll() is not None:
                print(f"[경고] 학생 프로세스가 비정상 종료되었습니다 (코드: {student_proc.poll()})")
                break
    except KeyboardInterrupt:
        print("\n[시스템] 종료 신호(Ctrl+C)가 감지되어 모든 서버를 안전하게 중단합니다...")
    finally:
        # 프로세스 자원 청소 및 포트 점유 해제
        print("[시스템] 자식 프로세스들을 종료시키는 중...")
        
        # 프로세스 트리째 종료 (terminate 만 하면 npm 은 cmd 만 죽고 node 가, 백엔드는 reloader 만 죽고 작업 프로세스가 남음)
        _kill_tree(backend_proc)
        _kill_tree(frontend_proc)
        _kill_tree(student_proc)

        print("==================================================")
        print("✅ 모든 개발 서버가 성공적으로 중단되었습니다.")
        print("==================================================")

if __name__ == "__main__":
    start_servers()
