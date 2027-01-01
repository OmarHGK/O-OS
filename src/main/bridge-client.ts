import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {
  isBridgeEvent,
  isBridgeResponse,
  parseBridgeLine,
  serializeBridgeRequest,
  type BridgeCommandMap,
  type BridgeCommandName,
  type BridgeEvent,
  type BridgeEventMap,
  type BridgeEventName,
} from '../shared/ipc-types';

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  cmd: BridgeCommandName;
}

export interface BridgeClientOptions {
  binaryPath?: string;
  maxRestarts?: number;
  defaultTimeoutMs?: number;
}

export class BridgeClient extends EventEmitter {
  private readonly binaryPath: string;
  private readonly maxRestarts: number;
  private readonly defaultTimeoutMs: number;

  private proc: ChildProcessWithoutNullStreams | null = null;
  private stdoutBuffer = '';
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();

  private shuttingDown = false;
  private restartCount = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private healthyTimer: ReturnType<typeof setTimeout> | null = null;
  private ready = false;

  constructor(options: BridgeClientOptions = {}) {
    super();
    this.binaryPath = options.binaryPath ?? BridgeClient.resolveBinaryPath();
    this.maxRestarts = options.maxRestarts ?? 3;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 5000;
  }

  static resolveBinaryPath(): string {
    const devPath = path.resolve(__dirname, '../../native/bin/o-os-bridge.exe');
    const resourcesPath =
      typeof process.resourcesPath === 'string' && process.resourcesPath.length > 0
        ? path.join(process.resourcesPath, 'native', 'bin', 'o-os-bridge.exe')
        : null;

    if (resourcesPath && fs.existsSync(resourcesPath)) {
      return resourcesPath;
    }
    if (fs.existsSync(devPath)) {
      return devPath;
    }
    return resourcesPath ?? devPath;
  }

  get isConnected(): boolean {
    return this.proc !== null && !this.proc.killed && this.proc.stdin.writable;
  }

  get isReady(): boolean {
    return this.ready && this.isConnected;
  }

  get resolvedBinaryPath(): string {
    return this.binaryPath;
  }

  start(): boolean {
    if (this.proc && !this.proc.killed) {
      return true;
    }
    this.shuttingDown = false;

    if (!fs.existsSync(this.binaryPath)) {
      console.warn(
        `[o-os:bridge] Native bridge binary not found at "${this.binaryPath}" — running in graceful degraded mode.`
      );
      return false;
    }

    try {
      const child = spawn(this.binaryPath, ['--parent-pid', String(process.pid)], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });

      this.proc = child;
      this.stdoutBuffer = '';
      this.ready = false;

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        this.handleStdoutChunk(chunk);
      });

      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => {
        const text = chunk.trim();
        if (text) {
          console.warn(`[o-os:bridge:stderr] ${text}`);
        }
      });

      child.on('error', (err) => {
        console.error('[o-os:bridge] Process error:', err.message);
        this.handleProcessExit(-1, null);
      });

      child.on('exit', (code, signal) => {
        this.handleProcessExit(code, signal);
      });

      if (this.healthyTimer) {
        clearTimeout(this.healthyTimer);
      }
      this.healthyTimer = setTimeout(() => {
        if (this.isConnected) {
          this.restartCount = 0;
        }
      }, 10_000);

      return true;
    } catch (err) {
      console.error(
        '[o-os:bridge] Failed to spawn bridge binary:',
        err instanceof Error ? err.message : String(err)
      );
      return false;
    }
  }

  private handleStdoutChunk(chunk: string): void {
    this.stdoutBuffer += chunk;
    let newlineIndex = this.stdoutBuffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = this.stdoutBuffer.slice(0, newlineIndex);
      this.stdoutBuffer = this.stdoutBuffer.slice(newlineIndex + 1);
      this.handleLine(line);
      newlineIndex = this.stdoutBuffer.indexOf('\n');
    }
  }

  private handleLine(line: string): void {
    const parsed = parseBridgeLine(line);
    if (!parsed) {
      return;
    }

    if (isBridgeResponse(parsed)) {
      const req = this.pending.get(parsed.id);
      if (!req) return;
      this.pending.delete(parsed.id);
      clearTimeout(req.timer);

      if (parsed.ok) {
        req.resolve(parsed.result);
      } else {
        const err = new Error(
          `Bridge command "${req.cmd}" failed: ${parsed.error}`
        );
        req.reject(err);
      }
      return;
    }

    if (isBridgeEvent(parsed)) {
      if (parsed.event === 'bridge.ready') {
        this.ready = true;
        this.restartCount = 0;
      }
      this.emit(parsed.event, parsed.data);
      this.emit('bridge:event', parsed);
    }
  }

  private handleProcessExit(code: number | null, signal: NodeJS.Signals | null): void {
    if (this.healthyTimer) {
      clearTimeout(this.healthyTimer);
      this.healthyTimer = null;
    }

    this.proc = null;
    this.ready = false;

    const exitReason = `Bridge exited (code=${String(code)}, signal=${String(signal)})`;
    for (const [id, req] of this.pending.entries()) {
      clearTimeout(req.timer);
      req.reject(new Error(`${exitReason} while awaiting "${req.cmd}"`));
      this.pending.delete(id);
    }

    this.emit('bridge:disconnected', { code, signal });

    if (this.shuttingDown) {
      return;
    }

    if (this.restartCount >= this.maxRestarts) {
      console.error(
        `[o-os:bridge] Exceeded max restart attempts (${this.maxRestarts}). Staying in degraded mode.`
      );
      return;
    }

    this.restartCount += 1;
    const delayMs = Math.min(5000, 1000 * Math.pow(2, this.restartCount - 1));
    console.warn(
      `[o-os:bridge] ${exitReason}. Restarting (${this.restartCount}/${this.maxRestarts}) in ${delayMs}ms...`
    );

    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
    }
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.shuttingDown) {
        this.start();
      }
    }, delayMs);
  }

  call<K extends BridgeCommandName>(
    cmd: K,
    params?: BridgeCommandMap[K]['params'],
    timeoutMs = this.defaultTimeoutMs
  ): Promise<BridgeCommandMap[K]['result']> {
    if (!this.isConnected || !this.proc) {
      return Promise.reject(
        new Error(`Native bridge is not connected (cannot invoke "${cmd}")`)
      );
    }

    const id = this.nextId++;
    const line = serializeBridgeRequest(id, cmd, params);

    return new Promise<BridgeCommandMap[K]['result']>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Bridge command "${cmd}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
        cmd,
      });

      try {
        this.proc!.stdin.write(line, 'utf8', (err) => {
          if (err) {
            const pendingReq = this.pending.get(id);
            if (pendingReq) {
              clearTimeout(pendingReq.timer);
              this.pending.delete(id);
              pendingReq.reject(
                new Error(`Failed writing "${cmd}" to bridge stdin: ${err.message}`)
              );
            }
          }
        });
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async callSafe<K extends BridgeCommandName>(
    cmd: K,
    params?: BridgeCommandMap[K]['params'],
    timeoutMs = this.defaultTimeoutMs
  ): Promise<BridgeCommandMap[K]['result'] | null> {
    if (!this.isConnected) {
      return null;
    }
    try {
      return await this.call(cmd, params, timeoutMs);
    } catch {
      return null;
    }
  }

  onBridgeEvent<K extends BridgeEventName>(
    event: K,
    listener: (data: BridgeEventMap[K]) => void
  ): () => void {
    this.on(event, listener);
    return () => {
      this.off(event, listener);
    };
  }

  onAnyBridgeEvent(listener: (evt: BridgeEvent) => void): () => void {
    this.on('bridge:event', listener);
    return () => {
      this.off('bridge:event', listener);
    };
  }

  /**
   * Best-effort synchronous write of system.restoreAll for fatal signal / crash hooks.
   */
  forceRestoreSync(): void {
    this.shuttingDown = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.proc && !this.proc.killed && this.proc.stdin.writable) {
      try {
        const payload = serializeBridgeRequest(this.nextId++, 'system.restoreAll');
        this.proc.stdin.write(payload, 'utf8');
      } catch {
        // Ignore — bridge parent-PID watchdog will also restore everything immediately
      }
    }
  }

  async shutdown(): Promise<void> {
    if (this.shuttingDown && !this.proc) {
      return;
    }
    this.shuttingDown = true;

    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.healthyTimer) {
      clearTimeout(this.healthyTimer);
      this.healthyTimer = null;
    }

    const child = this.proc;
    if (!child || child.killed) {
      this.proc = null;
      return;
    }

    try {
      await this.call('system.restoreAll', undefined, 1500);
    } catch {
      // Fall back to direct write if request timed out
      this.forceRestoreSync();
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };

      const killTimer = setTimeout(() => {
        try {
          if (!child.killed) {
            child.kill();
          }
        } catch {
          // ignore
        }
        done();
      }, 600);

      child.once('exit', () => {
        clearTimeout(killTimer);
        done();
      });

      try {
        child.stdin.end();
      } catch {
        try {
          child.kill();
        } catch {
          // ignore
        }
      }
    });

    this.proc = null;
    this.ready = false;
  }
}
