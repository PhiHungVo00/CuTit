#!/usr/bin/env python3
"""CI-only real host audio -> authenticated Android Emulator virtual microphone.

Never writes audio to app storage or hooks AudioRecord. The official emulator
service provides the input device; the existing app/UI/PCM/RTP checks decide
whether a test succeeds. The only source is the CI-owned PulseAudio monitor.
"""
import ipaddress
import math
import os
from pathlib import Path
import re
import select
import signal
import stat
import struct
import subprocess
import sys
import threading
import time

RATE, CHANNELS, CHUNK_MS = 44100, 2, 20
CHUNK_BYTES = RATE * CHANNELS * 2 * CHUNK_MS // 1000
PORT = 8554
PHASES = {
    'preflight': (['node', 'apps/mobile/scripts/emulator-smoke.mjs', '--preflight-mic'], 7 * 60),
    'smoke': (['node', 'apps/mobile/scripts/emulator-smoke.mjs'], 39 * 60),
    'call': (['node', 'apps/mobile/scripts/call-smoke.mjs'], 9 * 60),
}
INFRA_FAILURE = 44


class GuardFailure(Exception):
    pass


def require(condition, reason):
    if not condition:
        raise GuardFailure(reason)


def fixed_read(path, limit=16384):
    # The token is only read from the exact, own, regular discovery file. It
    # never enters argv, inherited environment, output, or a test artifact.
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        meta = os.fstat(fd)
        require(stat.S_ISREG(meta.st_mode) and meta.st_uid == os.getuid(), 'discovery-owner')
        require(0 < meta.st_size <= limit, 'discovery-size')
        data = os.read(fd, limit + 1)
        require(0 < len(data) <= limit, 'discovery-size')
        return data.decode('utf-8')
    finally:
        os.close(fd)


def parse_discovery(text, expected_avd):
    fields = {}
    for line in text.splitlines():
        key, sep, value = line.partition('=')
        if sep:
            require(key not in fields, 'discovery-duplicate')
            fields[key] = value
    require(fields.get('port.serial') == '5554' and fields.get('avd.id') == 'cutit-rn-smoke', 'discovery-avd')
    require(fields.get('avd.dir') == str(expected_avd), 'discovery-directory')
    require(fields.get('grpc.port') == str(PORT), 'discovery-port')
    token = fields.get('grpc.token', '')
    require(re.fullmatch(r'[A-Za-z0-9_+/=-]{32,256}', token) is not None, 'discovery-auth')
    return token


def local_listener(text, pid, firewalled=False):
    endpoints = set()
    for line in text.splitlines():
        parts = line.split(None, 5)
        require(len(parts) == 6 and parts[0] == 'LISTEN', 'listener-format')
        address, port = parts[3].rsplit(':', 1)
        require(port == str(PORT), 'listener-port')
        # ss prints '*' for a dual-stack wildcard socket. Only the disposable runner whose
        # workflow already rejects every non-loopback packet to this port may use it.
        wildcard = address in ('*', '0.0.0.0', '[::]')
        require(not wildcard or firewalled, 'listener-wildcard-without-firewall')
        addr = ipaddress.ip_address('127.0.0.1' if wildcard else address.strip('[]'))
        # gRPC binds 127.0.0.1 through a dual-stack socket, which ss prints as ::ffff:127.0.0.1.
        # Python before 3.13 does not report that mapped address as loopback.
        addr = getattr(addr, 'ipv4_mapped', None) or addr
        require(addr.is_loopback, 'listener-not-loopback')
        pids = set(re.findall(r'pid=(\d+)', parts[5]))
        require(pids == {str(pid)}, 'listener-owner')
        endpoints.add(f'[{addr}]:{PORT}' if addr.version == 6 else f'{addr}:{PORT}')
    require(bool(endpoints), 'listener-missing')
    return sorted(endpoints)[0]


def loopback_only_firewall():
    # Set by the workflow only after both REJECT rules exist; recheck them here.
    if os.environ.get('CUTIT_GRPC_LOOPBACK_ONLY') != '1':
        return False
    rule = ['INPUT', '!', '-i', 'lo', '-p', 'tcp', '--dport', str(PORT), '-j', 'REJECT']
    return all(subprocess.run(['sudo', '-n', tool, '-C', *rule], timeout=5, stdout=subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL).returncode == 0 for tool in ('iptables', 'ip6tables'))


def listener_summary(text, pid):
    # Port numbers and address class of this emulator only: no path, token or other process.
    rows = []
    for line in text.splitlines():
        parts = line.split(None, 5)
        if len(parts) == 6 and f'pid={pid},' in parts[5]:
            address, port = parts[3].rsplit(':', 1)
            loopback = address in ('127.0.0.1', '[::1]', '[::ffff:127.0.0.1]')
            wildcard = address in ('*', '0.0.0.0', '[::]')
            rows.append(f"{port}:{'loopback' if loopback else 'wildcard' if wildcard else 'other'}")
    return ','.join(sorted(rows)) or 'none'


def discovery_path(reply, discovery, pid, uid_runtime=None):
    # Android Emulator's official ADB console returns its own file path followed by OK.
    # Never list directories or print the returned path. Only the exact verified QEMU PID,
    # isolated runtime root (or the documented uid-private Linux runtime), and safe file.
    require(0 < len(reply) <= 4096, 'discovery-command')
    try:
        lines = reply.decode('utf-8').splitlines()
    except UnicodeError:
        raise GuardFailure('discovery-command') from None
    require(len(lines) == 2 and lines[1] == 'OK' and bool(lines[0]), 'discovery-command')
    path = Path(lines[0])
    require(path.is_absolute() and path.name in (f'pid_{pid}.ini', f'pid_{pid}_info.ini'),
            'discovery-path')
    runtime = uid_runtime if uid_runtime is not None else Path('/run/user') / str(os.getuid())
    roots = {discovery: discovery, discovery / 'avd/running': discovery,
             runtime / 'avd/running': runtime}
    root = roots.get(path.parent)
    require(root is not None, 'discovery-path')
    try:
        root_meta = root.stat()
        require(root.resolve(strict=True) == root and stat.S_ISDIR(root_meta.st_mode) and
                root_meta.st_uid == os.getuid() and not root_meta.st_mode & 0o077, 'discovery-private')
        # No symlink in either nested directory, no non-owner write permission.
        parent = path.parent
        while parent != root:
            meta = parent.stat()
            require(parent.resolve(strict=True) == parent and stat.S_ISDIR(meta.st_mode) and
                    meta.st_uid == os.getuid() and not meta.st_mode & 0o022, 'discovery-private')
            parent = parent.parent
        require(path.resolve(strict=True) == path and path.is_file(), 'discovery-file')
    except OSError:
        raise GuardFailure('discovery-file') from None
    return path


def ci_endpoint():
    require(os.environ.get('GITHUB_ACTIONS') == 'true' and os.environ.get('ANDROID_SERIAL') == 'emulator-5554', 'ci-only')
    temp = Path(os.environ['RUNNER_TEMP']).resolve(strict=True)
    discovery = temp / 'cutit-rn-grpc-runtime'
    meta = discovery.stat()
    require(discovery.resolve() == discovery and stat.S_ISDIR(meta.st_mode) and meta.st_uid == os.getuid() and not meta.st_mode & 0o077, 'discovery-private')
    avd_home = temp / 'cutit-rn-avd'
    expected_avd = (avd_home / 'cutit-rn-smoke.avd').resolve(strict=True)
    require(expected_avd.parent == avd_home, 'avd-private')
    pid_text = fixed_read(temp / 'cutit-rn-qemu.pid', 64).strip()
    require(re.fullmatch(r'[1-9]\d*', pid_text) is not None, 'qemu-pid')
    pid = int(pid_text)
    proc = Path('/proc') / pid_text
    sdk = Path(os.environ['ANDROID_HOME']).resolve(strict=True)
    executable = (sdk / 'emulator/qemu/linux-x86_64/qemu-system-x86_64').resolve(strict=True)
    require((proc / 'exe').resolve(strict=True) == executable and proc.stat().st_uid == os.getuid(), 'qemu-executable')
    environ = (proc / 'environ').read_bytes().split(b'\0')
    require(f'ANDROID_AVD_HOME={avd_home}'.encode() in environ and f'XDG_RUNTIME_DIR={discovery}'.encode() in environ, 'qemu-private')
    name = subprocess.check_output([str(sdk / 'platform-tools/adb'), '-s', 'emulator-5554', 'emu', 'avd', 'name'], timeout=5, stderr=subprocess.DEVNULL)
    require(b'cutit-rn-smoke' in name.splitlines(), 'ci-serial')
    uid = subprocess.check_output([str(sdk / 'platform-tools/adb'), '-s', 'emulator-5554', 'shell', 'id', '-u'], timeout=5, stderr=subprocess.DEVNULL)
    require(uid.strip() == b'2000', 'guest-not-normal-shell')
    # Verify the exact owned loopback listener before ever opening its token file.
    listeners = subprocess.check_output(['ss', '-H', '-ltnp', f'sport = :{PORT}'], text=True, timeout=5, stderr=subprocess.DEVNULL)
    every = subprocess.check_output(['ss', '-H', '-ltnp'], text=True, timeout=5, stderr=subprocess.DEVNULL)
    print(f'SMOKE_VIRTUAL_MIC emulatorListeners={listener_summary(every, pid)}', flush=True)
    endpoint = local_listener(listeners, pid, loopback_only_firewall())
    print('SMOKE_VIRTUAL_MIC ownedLoopback=true', flush=True)
    try:
        reply = subprocess.check_output([str(sdk / 'platform-tools/adb'), '-s', 'emulator-5554',
                                         'emu', 'avd', 'discoverypath'], timeout=5, stderr=subprocess.DEVNULL)
    except (subprocess.SubprocessError, OSError):
        raise GuardFailure('discovery-command') from None
    path = discovery_path(reply, discovery, pid)
    token = parse_discovery(fixed_read(path), expected_avd)
    print('SMOKE_VIRTUAL_MIC exactDiscoveryFile=true', flush=True)
    return endpoint, token


def pcm_rms(data):
    require(len(data) > 0 and len(data) % (CHANNELS * 2) == 0, 'host-pcm-shape')
    values = [x[0] for x in struct.iter_unpack('<h', data)]
    return math.sqrt(sum(x*x for x in values) / len(values)) / 32768


def capture_bytes(proc, count, stop):
    data = bytearray()
    deadline = time.monotonic() + 5
    while len(data) < count:
        require(not stop.is_set() and proc.poll() is None, 'host-capture-stopped')
        remain = deadline - time.monotonic()
        require(remain > 0, 'host-capture-timeout')
        ready, _, _ = select.select([proc.stdout], [], [], min(remain, 0.2))
        if ready:
            chunk = os.read(proc.stdout.fileno(), count - len(data))
            require(bool(chunk), 'host-capture-eof')
            data.extend(chunk)
    return bytes(data)


def stop_child(proc, group=False):
    if proc is not None and proc.poll() is None:
        try:
            if group:
                os.killpg(proc.pid, signal.SIGTERM)
            else:
                proc.terminate()
            proc.wait(timeout=5)
        except ProcessLookupError:
            pass
        except subprocess.TimeoutExpired:
            if group:
                os.killpg(proc.pid, signal.SIGKILL)
            else:
                proc.kill()
            proc.wait(timeout=5)


def run_phase(phase):
    # Imported only by the scoped runner, from bindings generated from the
    # installed emulator's exact SDK proto in a private venv, never app code.
    import grpc
    from google.protobuf.empty_pb2 import Empty
    import emulator_controller_pb2 as proto
    import emulator_controller_pb2_grpc as rpc

    endpoint, token = ci_endpoint()
    pulse = os.environ.get('PULSE_SERVER', '')
    require(pulse.startswith('unix:/'), 'pulse-not-local')
    socket = Path(pulse.removeprefix('unix:')).stat()
    require(stat.S_ISSOCK(socket.st_mode) and socket.st_uid == os.getuid(), 'pulse-not-own')
    command, timeout = PHASES[phase]
    capture = child = stream = None
    stop = threading.Event()
    first_sent = threading.Event()
    packet_count = 0
    previous_handlers = {sig: signal.signal(sig, lambda *_: stop.set()) for sig in (signal.SIGTERM, signal.SIGINT)}
    channel = grpc.insecure_channel(endpoint, options=[('grpc.enable_retries', 0)])
    try:
        grpc.channel_ready_future(channel).result(timeout=8)
        stub = rpc.EmulatorControllerStub(channel)
        # No data is sent during the negative auth check, and an open endpoint
        # is never accepted. Use official bearer token only over verified loopback.
        try:
            stub.injectAudio(iter(()), timeout=4)
        except grpc.RpcError as exc:
            require(exc.code() in (grpc.StatusCode.UNAUTHENTICATED, grpc.StatusCode.PERMISSION_DENIED), 'auth-negative')
        else:
            raise GuardFailure('auth-open-endpoint')
        metadata = (('authorization', 'Bearer ' + token),)
        require(stub.getStatus(Empty(), timeout=5, metadata=metadata).booted, 'auth-vm-not-booted')
        # Empty authorized call confirms service availability and no leaked
        # prior microphone stream without delivering any audio data.
        stub.injectAudio(iter(()), timeout=5, metadata=metadata)
        require(not stop.is_set(), 'interrupted')
        print(f'SMOKE_VIRTUAL_MIC phase={phase} authenticatedLoopback=true', flush=True)
        capture = subprocess.Popen(['parec', '--raw', '--device=cutit.monitor', '--format=s16le',
                                    f'--rate={RATE}', f'--channels={CHANNELS}', '--latency-msec=20'],
                                   stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        first = capture_bytes(capture, CHUNK_BYTES * 5, stop)
        rms = pcm_rms(first)
        require(math.isfinite(rms) and rms >= 0.01, 'host-pcm-silent')
        print(f'SMOKE_VIRTUAL_MIC phase={phase} hostFrames={len(first)//(CHANNELS*2)} hostRms={rms:.5f}', flush=True)
        audio_format = proto.AudioFormat(samplingRate=RATE, channels=proto.AudioFormat.Stereo,
                                         format=proto.AudioFormat.AUD_FMT_S16, mode=proto.AudioFormat.MODE_REAL_TIME)

        def packets():
            nonlocal packet_count
            # All bytes come from parec's actual monitor. No synthesized buffer,
            # prerecorded fixture, app file or audio override is used here.
            pending = first
            while not stop.is_set():
                if not pending:
                    pending = capture_bytes(capture, CHUNK_BYTES, stop)
                block, pending = pending[:CHUNK_BYTES], pending[CHUNK_BYTES:]
                packet_count += 1
                first_sent.set()
                yield proto.AudioPacket(format=audio_format, timestamp=time.time_ns() // 1000, audio=block)

        stream = stub.injectAudio.future(packets(), timeout=timeout + 20, metadata=metadata)
        require(first_sent.wait(10) and not stream.done() and capture.poll() is None, 'stream-not-running')
        child = subprocess.Popen(command, start_new_session=True)
        deadline = time.monotonic() + timeout
        while child.poll() is None:
            require(not stop.is_set(), 'interrupted')
            require(time.monotonic() < deadline, 'phase-timeout')
            require(not stream.done() and capture.poll() is None, 'stream-ended')
            time.sleep(0.25)
        require(not stop.is_set() and not stream.done() and capture.poll() is None, 'stream-ended')
        # Preserve the existing real test status, including HAL preflight42 and
        # ordinary failure43. A green app phase additionally needs host packets.
        if child.returncode == 0:
            require(packet_count >= 100, 'host-stream-too-short')
        print(f'SMOKE_VIRTUAL_MIC phase={phase} hostPackets={packet_count} appExit={child.returncode}', flush=True)
        return child.returncode if child.returncode >= 0 else INFRA_FAILURE
    except grpc.RpcError as exc:
        # Fixed enum only: neither endpoint details nor metadata are logged.
        print(f'SMOKE_VIRTUAL_MIC phase={phase} grpcStatus={exc.code().name}', file=sys.stderr, flush=True)
        return INFRA_FAILURE
    finally:
        stop.set()
        if stream is not None:
            stream.cancel()
        stop_child(child, group=True)
        stop_child(capture)
        channel.close()
        # The emulator's bounded input queue is drained/cancelled before the
        # next independently authenticated phase begins.
        time.sleep(0.4)
        for sig, handler in previous_handlers.items():
            signal.signal(sig, handler)


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in PHASES:
        return INFRA_FAILURE
    phase = sys.argv[1]
    try:
        return run_phase(phase)
    except GuardFailure as exc:
        print(f'SMOKE_VIRTUAL_MIC phase={phase} guard={exc}', file=sys.stderr, flush=True)
    except Exception as exc:
        # No exception string, arguments, token, raw PCM or external data.
        print(f'SMOKE_VIRTUAL_MIC phase={phase} failureType={type(exc).__name__}', file=sys.stderr, flush=True)
    return INFRA_FAILURE


if __name__ == '__main__':
    sys.exit(main())
