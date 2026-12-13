import { createHash } from 'node:crypto';
import Client from './ssh2.mjs';

// Unix probes print CPU %, used/total RAM, used/total system disk, RX/s, TX/s, uptime.
const linux = `
export LC_ALL=C
sample() {
  awk '/^cpu / {printf "%.0f %.0f\\n", $2+$3+$4+$5+$6+$7+$8+$9, $5+$6}' /proc/stat
  awk 'NR>2 && $1!="lo:" {rx+=$2; tx+=$10} END {printf "%.0f %.0f\\n", rx, tx}' /proc/net/dev
  cut -d' ' -f1 /proc/uptime
}
set -- $(sample)
sleep 1
set -- "$@" $(sample)
echo "$@" | awk '{print 100*(1-($7-$2)/($6-$1))}'
awk '/^MemTotal:/ {t=$2} /^MemAvailable:/ {a=$2} END {printf "%.0f %.0f\\n", (t-a)*1024, t*1024}' /proc/meminfo
df -Pk / | awk 'END {printf "%.0f %.0f\\n", $3*1024, $2*1024}'
echo "$@" | awk '{print ($8-$3)/($10-$5), ($9-$4)/($10-$5), $10}'
`;

const macos = `
export LC_ALL=C
network() {
  netstat -ibn | awk '$3 ~ /^<Link/ && $1 !~ /^lo/ {rx+=$7; tx+=$10} END {printf "%.0f %.0f\\n",rx,tx}'
}
a=$(network)
top -l 2 -s 1 -n 0 | awk '/CPU usage/ {cpu=100-$7} END {print cpu}'
b=$(network)
vm_stat | awk -v t="$(sysctl -n hw.memsize)" 'NR==1 {p=$8} /Pages free:|Pages inactive:|Pages speculative:/ {f+=$NF} END {printf "%.0f %.0f\\n",t-f*p,t}'
df -Pk /System/Volumes/Data | awk 'END {printf "%.0f %.0f\\n", ($2-$4)*1024, $2*1024}'
echo "$a $b" | awk '{print $3-$1, $4-$2}'
sysctl -n kern.boottime | awk -v now="$(date +%s)" '{print now-$4}'
`;

const windows = `
$ErrorActionPreference = 'Stop'
$os = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'"
$disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$env:SystemDrive'"
$net = Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface
@(
  $cpu.PercentProcessorTime
  ($os.TotalVisibleMemorySize - $os.FreePhysicalMemory) * 1024
  $os.TotalVisibleMemorySize * 1024
  $disk.Size - $disk.FreeSpace
  $disk.Size
  ($net | Measure-Object BytesReceivedPersec -Sum).Sum
  ($net | Measure-Object BytesSentPersec -Sum).Sum
  [int](((Get-Date) - $os.LastBootUpTime).TotalSeconds)
) -join ' '
`;

export const commands = {
  Linux: linux,
  macOS: macos,
  Windows: 'powershell.exe -NoProfile -NonInteractive -EncodedCommand ' + Buffer.from(windows, 'utf16le').toString('base64'),
};

export function parseSample(output) {
  const values = output.trim().split(/\s+/).map(Number);
  const [cpu, ram, ramTotal, disk, diskTotal, rx, tx, uptime] = values;
  if (values.length !== 8 || !values.every(Number.isFinite) || ramTotal <= 0 || diskTotal <= 0) {
    throw new Error('采集数据不完整，请检查系统类型和读取权限。');
  }
  return { cpu, ram, ramTotal, disk, diskTotal, rx: Math.max(0, rx), tx: Math.max(0, tx), uptime };
}

function execute(client, command) {
  return new Promise((resolve, reject) => {
    client.exec(command, (error, stream) => {
      if (error) return reject(error);
      let output = '';
      stream.stderr.resume();
      stream.setEncoding('utf8').on('data', chunk => output += chunk);
      stream.on('error', reject);
      stream.on('close', code => resolve({ code, output: output.trim() }));
    });
  });
}

async function probe(client, system) {
  if (system === 'auto') {
    const { output } = await execute(client, 'uname -s');
    system = output === 'Darwin' ? 'macOS' : output === 'Linux' ? 'Linux' : 'Windows';
  }
  const { code, output } = await execute(client, commands[system]);
  if (code !== 0) throw new Error(system + ' 采集失败，请检查系统类型和读取权限。');
  return { system, ...parseSample(output) };
}

export async function collect(config, signal) {
  const { host, port, username, auth, secret, fingerprint, system } = config;
  const client = new Client();
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(20000)]);
  let actual;
  try {
    return await new Promise((resolve, reject) => {
      timeout.throwIfAborted();
      timeout.onabort = () => reject(new Error('SSH 采集超时或已取消。'));
      client.on('error', reject);
      client.once('close', () => reject(new Error('SSH 连接已关闭。')));
      client.once('ready', () => probe(client, system).then(
        sample => resolve({ ...sample, fingerprint: actual }), reject,
      ));
      client.connect({
        host, port, username, readyTimeout: 10000,
        ...(auth === 'key' ? { privateKey: secret } : { password: secret }),
        hostVerifier(key) {
          actual = 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '');
          if (!fingerprint || actual === fingerprint) return true;
          reject(new Error('SSH 主机指纹不匹配，请核对服务器身份。'));
          return false;
        },
      });
    });
  } finally {
    timeout.onabort = null;
    client.destroy();
  }
}
