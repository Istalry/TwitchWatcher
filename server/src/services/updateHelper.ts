import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { UpdateError } from './updateManifest';

/** Added to the relaunched app's switches; see `openBrowser` in server.ts. */
export const UPDATED_SWITCH = '--updated';

const HELPER_START_TIMEOUT_MS = 20_000;

export interface HelperFiles {
    script: string;
    /** Written by the helper once it runs: PowerShell is allowed on this PC. */
    started: string;
    /** Written by the app as its very last step: without it the helper does nothing. */
    go: string;
    /** Written by the helper: `{ version, code }`, read by the app at the next start. */
    result: string;
    log: string;
    setupLog: string;
}

export interface HelperJob {
    pid: number;
    version: string;
    setupPath: string;
    exePath: string;
    /** The user's own launch switches, passed on to the relaunched app. */
    args: string[];
    files: HelperFiles;
}

/** PowerShell also closes a single-quoted string on typographic quotes, so all of them are doubled. */
export const psQuote = (s: string) => `'${s.replace(/['\u2018\u2019\u201A\u201B]/g, '$&$&')}'`;

/** Quotes one argument the way CommandLineToArgvW (and so Node) reads it back. */
export function winArg(arg: string): string {
    if (arg && !/[\s"]/.test(arg)) return arg;
    return `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
}

/** Same switches as the installer smoke test in release.yml, minus the task override: Inno Setup then keeps the user's shortcut choice. */
export const setupArgs = (logFile: string) => ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CURRENTUSER', `/LOG="${logFile}"`].join(' ');

/**
 * The script that outlives the app: waits for it to exit, installs, and starts it again whatever happened.
 * Processes are started through .NET because `Start-Process` treats `[` and `]` in paths as wildcards.
 */
export function buildHelperScript({ pid, version, setupPath, exePath, args, files }: HelperJob): string {
    const appArgs = [...args.filter(a => a !== UPDATED_SWITCH), UPDATED_SWITCH].map(winArg).join(' ');
    return `# Written by TwitchWatcher to install version ${version}. Safe to delete.
$ErrorActionPreference = 'Continue'
# pkg gives this variable to every child process. An exe that finds its own path in it runs its first
# switch as a script instead of starting the app.
[Environment]::SetEnvironmentVariable('PKG_EXECPATH', $null)
function Write-Log([string]$text) {
    try { [IO.File]::AppendAllText(${psQuote(files.log)}, (Get-Date -Format o) + ' ' + $text + [Environment]::NewLine) } catch { }
}
function Start-Program([string]$file, [string]$arguments, [bool]$shell) {
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $file
    $info.Arguments = $arguments
    $info.WorkingDirectory = [IO.Path]::GetDirectoryName($file)
    $info.UseShellExecute = $shell
    return [System.Diagnostics.Process]::Start($info)
}

Write-Log 'Update to ${version}: waiting for TwitchWatcher (process ${pid}) to exit'
[IO.File]::WriteAllText(${psQuote(files.started)}, '')
try { Wait-Process -Id ${pid} -Timeout 90 -ErrorAction Stop } catch { Write-Log $_.Exception.Message }
if (-not [IO.File]::Exists(${psQuote(files.go)})) {
    Write-Log 'TwitchWatcher did not hand over: nothing installed'
    exit
}

$code = -1
try {
    $setup = Start-Program ${psQuote(setupPath)} ${psQuote(setupArgs(files.setupLog))} $false
    if ($setup.WaitForExit(600000)) { $code = $setup.ExitCode } else { $code = -2 }
} catch { Write-Log $_.Exception.Message }
Write-Log "Setup finished with code $code"
try { [IO.File]::WriteAllText(${psQuote(files.result)}, '{"version":"${version}","code":' + $code + '}') } catch { Write-Log $_.Exception.Message }

# A shell start gives the app its own console window, as a double-click does.
try { $null = Start-Program ${psQuote(exePath)} ${psQuote(appArgs)} $true; Write-Log 'TwitchWatcher started again' } catch { Write-Log $_.Exception.Message }
`;
}

export function helperFiles(dir: string): HelperFiles {
    const token = crypto.randomBytes(6).toString('hex');
    return {
        script: path.join(dir, `install-${token}.ps1`),
        started: path.join(dir, `started-${token}`),
        go: path.join(dir, `go-${token}`),
        result: path.join(dir, 'result.json'),
        log: path.join(dir, 'update.log'),
        setupLog: path.join(dir, 'setup.log'),
    };
}

/** Windows PowerShell cannot load its own modules when it inherits PowerShell 7's module path. */
export function windowsPowerShellEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env, ...extra };
    for (const key of Object.keys(env)) if (key.toLowerCase() === 'psmodulepath') delete env[key];
    return env;
}

/**
 * Starts the helper and waits until it reports itself running. A PC whose policy blocks PowerShell
 * scripts fails here, while the app is still up, instead of closing the app for nothing.
 * Returns the function that gives the final go, to call right before the process exits.
 */
export async function launchHelper(job: HelperJob, timeoutMs = HELPER_START_TIMEOUT_MS): Promise<() => void> {
    // The BOM makes Windows PowerShell 5.1 read the file as UTF-8.
    fs.writeFileSync(job.files.script, `\uFEFF${buildHelperScript(job)}`, 'utf8');
    // `start` gives PowerShell a console of its own: spawned detached without one, it exits at once and runs nothing.
    // The path travels in the environment, because cmd would expand a `%` in it.
    const line = 'start "" /min powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "%TW_UPDATE_SCRIPT%"';
    const child = spawn('cmd.exe', ['/d', '/s', '/c', `"${line}"`], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        windowsVerbatimArguments: true,
        env: windowsPowerShellEnv({ TW_UPDATE_SCRIPT: job.files.script }),
    });
    let spawnFailed = false;
    child.on('error', () => { spawnFailed = true; });
    child.unref();

    const deadline = Date.now() + timeoutMs;
    while (!fs.existsSync(job.files.started)) {
        if (spawnFailed || Date.now() > deadline) {
            throw new UpdateError('Windows did not let the update helper start. Install this version from the release page instead.');
        }
        await new Promise(r => setTimeout(r, 100));
    }
    return () => fs.writeFileSync(job.files.go, '');
}
