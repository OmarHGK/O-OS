import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type { WebContents } from 'electron';
import type {
  FsEntry,
  FsEntryKind,
  FsQuickLocation,
  WatchedFolderKind,
} from '../shared/ipc-types';

const WINDOWS_SYSTEM_HIDDEN = new Set([
  'desktop.ini',
  'thumbs.db',
  'ntuser.dat',
  'ntuser.dat.log1',
  'ntuser.dat.log2',
  'ntuser.ini',
  '$recycle.bin',
  'system volume information',
  'pagefile.sys',
  'hiberfil.sys',
  'swapfile.sys',
  'dumpstack.log.tmp',
]);

const MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.yaml': 'text/yaml',
  '.yml': 'text/yaml',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.cjs': 'text/javascript',
  '.jsx': 'text/javascript',
  '.ts': 'text/typescript',
  '.tsx': 'text/typescript',
  '.cs': 'text/x-csharp',
  '.py': 'text/x-python',
  '.rs': 'text/x-rust',
  '.go': 'text/x-go',
  '.ps1': 'text/x-powershell',
  '.sh': 'text/x-shellscript',
  '.zip': 'application/zip',
  '.7z': 'application/x-7z-compressed',
  '.tar': 'application/x-tar',
  '.gz': 'application/gzip',
};

// Minimal valid RGBA PNG generator (pure Node zlib, zero external assets)
function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

export function createGlassIconPng(size = 32): Buffer {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const radius = size * 0.24;
  const pad = 2;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // PNG filter: None
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const inBoxX = x >= pad && x < size - pad;
      const inBoxY = y >= pad && y < size - pad;
      if (!inBoxX || !inBoxY) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      const cx = Math.max(pad + radius, Math.min(size - pad - 1 - radius, x));
      const cy = Math.max(pad + radius, Math.min(size - pad - 1 - radius, y));
      const dist = Math.hypot(x - cx, y - cy);

      if (dist <= radius + 0.5) {
        const isBorder =
          dist >= radius - 0.9 ||
          x === pad ||
          x === size - pad - 1 ||
          y === pad ||
          y === size - pad - 1;
        if (isBorder) {
          raw[px] = 240;
          raw[px + 1] = 244;
          raw[px + 2] = 250;
          raw[px + 3] = 200;
        } else {
          // Subtle glass obsidian fill with document fold lines
          const isLine =
            (y === Math.floor(size * 0.42) || y === Math.floor(size * 0.58)) &&
            x >= Math.floor(size * 0.28) &&
            x <= Math.floor(size * 0.72);
          if (isLine) {
            raw[px] = 235;
            raw[px + 1] = 240;
            raw[px + 2] = 248;
            raw[px + 3] = 210;
          } else {
            raw[px] = 22;
            raw[px + 1] = 27;
            raw[px + 2] = 38;
            raw[px + 3] = 235;
          }
        }
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw);

  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

type ElectronModule = typeof import('electron');

function loadElectronOptional(): ElectronModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('electron') as ElectronModule;
    if (mod && typeof mod === 'object' && 'shell' in mod) {
      return mod;
    }
    return null;
  } catch {
    return null;
  }
}

function isHiddenFileName(name: string): boolean {
  if (!name) return false;
  if (name.startsWith('.')) return true;
  return WINDOWS_SYSTEM_HIDDEN.has(name.toLowerCase());
}

function validateFileName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') {
    throw new Error(`Invalid file or folder name: "${name}"`);
  }
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(trimmed)) {
    throw new Error(`File or folder name contains illegal characters: "${name}"`);
  }
  return trimmed;
}

async function resolveNonConflictingPath(destDir: string, baseName: string): Promise<string> {
  const direct = path.join(destDir, baseName);
  if (!fs.existsSync(direct)) {
    return direct;
  }
  const ext = path.extname(baseName);
  const stem = ext ? baseName.slice(0, -ext.length) : baseName;
  for (let i = 1; i < 10_000; i++) {
    const candidate = path.join(destDir, `${stem} (${i})${ext}`);
    if (!fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return path.join(destDir, `${stem}_${Date.now()}${ext}`);
}

export class FsService {
  getMimeType(filePath: string): string {
    const ext = path.extname(filePath).toLowerCase();
    return MIME_MAP[ext] ?? 'application/octet-stream';
  }

  private statToEntry(targetPath: string, stats: fs.Stats, nameOverride?: string): FsEntry {
    const resolved = path.resolve(targetPath);
    const name = nameOverride ?? (path.basename(resolved) || resolved);
    let kind: FsEntryKind = 'file';
    if (stats.isSymbolicLink()) {
      kind = 'symlink';
    } else if (stats.isDirectory()) {
      kind = 'directory';
    }

    const extension = kind === 'directory' ? '' : path.extname(name).toLowerCase();
    return {
      name,
      path: resolved,
      kind,
      extension,
      sizeBytes: kind === 'directory' ? 0 : stats.size,
      modifiedAt: Math.round(stats.mtimeMs),
      createdAt: Math.round(stats.birthtimeMs || stats.ctimeMs),
      isHidden: isHiddenFileName(name),
    };
  }

  async stat(targetPath: string): Promise<FsEntry | null> {
    if (!targetPath) return null;
    try {
      const resolved = path.resolve(targetPath);
      const lstat = await fsp.lstat(resolved);
      if (lstat.isSymbolicLink()) {
        try {
          const targetStat = await fsp.stat(resolved);
          const entry = this.statToEntry(resolved, targetStat);
          entry.kind = targetStat.isDirectory() ? 'directory' : 'symlink';
          return entry;
        } catch {
          return this.statToEntry(resolved, lstat);
        }
      }
      return this.statToEntry(resolved, lstat);
    } catch {
      return null;
    }
  }

  async listDir(
    dirPath: string,
    options: { showHidden?: boolean } = {}
  ): Promise<FsEntry[]> {
    const showHidden = Boolean(options.showHidden);

    if (!dirPath || dirPath.toLowerCase() === 'drives') {
      const drives = await this.getDrives();
      const now = Date.now();
      return drives.map((d) => ({
        name: d.name,
        path: d.path,
        kind: 'directory',
        extension: '',
        sizeBytes: 0,
        modifiedAt: now,
        createdAt: now,
        isHidden: false,
      }));
    }

    const resolvedDir = path.resolve(dirPath);
    const dirents = await fsp.readdir(resolvedDir, { withFileTypes: true });
    const entries: FsEntry[] = [];

    await Promise.all(
      dirents.map(async (dirent) => {
        const hidden = isHiddenFileName(dirent.name);
        if (hidden && !showHidden) {
          return;
        }
        const fullPath = path.join(resolvedDir, dirent.name);
        try {
          const stats = await fsp.lstat(fullPath);
          const entry = this.statToEntry(fullPath, stats, dirent.name);
          if (dirent.isSymbolicLink()) {
            entry.kind = 'symlink';
          }
          entries.push(entry);
        } catch {
          // Skip inaccessible system entries (e.g. locked junction points on Windows)
        }
      })
    );

    entries.sort((a, b) => {
      const aIsDir = a.kind === 'directory' ? 0 : 1;
      const bIsDir = b.kind === 'directory' ? 0 : 1;
      if (aIsDir !== bIsDir) return aIsDir - bIsDir;
      return a.name.localeCompare(b.name, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    });

    return entries;
  }

  async readText(filePath: string, maxBytes = 512 * 1024): Promise<string> {
    const resolved = path.resolve(filePath);
    const safeMax = Math.max(1, Math.min(maxBytes, 10 * 1024 * 1024));
    const handle = await fsp.open(resolved, 'r');
    try {
      const stats = await handle.stat();
      const bytesToRead = Math.min(stats.size, safeMax);
      if (bytesToRead <= 0) return '';
      const buffer = Buffer.allocUnsafe(bytesToRead);
      const { bytesRead } = await handle.read(buffer, 0, bytesToRead, 0);
      return buffer.subarray(0, bytesRead).toString('utf8');
    } finally {
      await handle.close();
    }
  }

  async writeText(filePath: string, content: string): Promise<FsEntry> {
    const resolved = path.resolve(filePath);
    await fsp.mkdir(path.dirname(resolved), { recursive: true });
    await fsp.writeFile(resolved, content, 'utf8');
    const entry = await this.stat(resolved);
    if (!entry) {
      throw new Error(`Failed to stat written file: ${resolved}`);
    }
    return entry;
  }

  async createDir(parentDir: string, name: string): Promise<FsEntry> {
    const safeName = validateFileName(name);
    const target = path.join(path.resolve(parentDir), safeName);
    await fsp.mkdir(target, { recursive: true });
    const entry = await this.stat(target);
    if (!entry) {
      throw new Error(`Failed to create directory: ${target}`);
    }
    return entry;
  }

  async createFolder(parentDir: string, name: string): Promise<FsEntry> {
    return this.createDir(parentDir, name);
  }

  async rename(oldPath: string, newName: string): Promise<FsEntry> {
    const safeName = validateFileName(newName);
    const resolvedOld = path.resolve(oldPath);
    const nextPath = path.join(path.dirname(resolvedOld), safeName);
    if (resolvedOld !== nextPath) {
      await fsp.rename(resolvedOld, nextPath);
    }
    const entry = await this.stat(nextPath);
    if (!entry) {
      throw new Error(`Failed to stat renamed path: ${nextPath}`);
    }
    return entry;
  }

  async copy(paths: string[], destDir: string): Promise<FsEntry[]> {
    const resolvedDest = path.resolve(destDir);
    await fsp.mkdir(resolvedDest, { recursive: true });
    const results: FsEntry[] = [];

    for (const srcPath of paths) {
      const resolvedSrc = path.resolve(srcPath);
      const baseName = path.basename(resolvedSrc);
      const targetPath = await resolveNonConflictingPath(resolvedDest, baseName);
      await fsp.cp(resolvedSrc, targetPath, {
        recursive: true,
        preserveTimestamps: true,
      });
      const entry = await this.stat(targetPath);
      if (entry) {
        results.push(entry);
      }
    }

    return results;
  }

  async move(paths: string[], destDir: string): Promise<FsEntry[]> {
    const resolvedDest = path.resolve(destDir);
    await fsp.mkdir(resolvedDest, { recursive: true });
    const results: FsEntry[] = [];

    for (const srcPath of paths) {
      const resolvedSrc = path.resolve(srcPath);
      const baseName = path.basename(resolvedSrc);
      const targetPath = await resolveNonConflictingPath(resolvedDest, baseName);
      if (resolvedSrc.toLowerCase() === targetPath.toLowerCase()) {
        const entry = await this.stat(resolvedSrc);
        if (entry) results.push(entry);
        continue;
      }

      try {
        await fsp.rename(resolvedSrc, targetPath);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === 'EXDEV' || code === 'EPERM') {
          await fsp.cp(resolvedSrc, targetPath, {
            recursive: true,
            preserveTimestamps: true,
          });
          await fsp.rm(resolvedSrc, { recursive: true, force: true });
        } else {
          throw err;
        }
      }

      const entry = await this.stat(targetPath);
      if (entry) {
        results.push(entry);
      }
    }

    return results;
  }

  async deleteToTrash(paths: string[]): Promise<boolean> {
    const electronMod = loadElectronOptional();
    let allOk = true;
    for (const target of paths) {
      const resolved = path.resolve(target);
      try {
        if (electronMod) {
          await electronMod.shell.trashItem(resolved);
        } else {
          await fsp.rm(resolved, { recursive: true, force: true });
        }
      } catch {
        allOk = false;
      }
    }
    return allOk;
  }

  async openPath(targetPath: string): Promise<boolean> {
    const electronMod = loadElectronOptional();
    if (!electronMod) return false;
    const errorMsg = await electronMod.shell.openPath(path.resolve(targetPath));
    return errorMsg === '';
  }

  revealInExplorer(targetPath: string): void {
    const electronMod = loadElectronOptional();
    if (!electronMod) return;
    electronMod.shell.showItemInFolder(path.resolve(targetPath));
  }

  openInVSCode(targetPath: string): boolean {
    try {
      const resolved = path.resolve(targetPath);
      const child = spawn('code', [resolved], {
        detached: true,
        stdio: 'ignore',
        shell: true,
        windowsHide: true,
      });
      child.unref();
      return true;
    } catch {
      return false;
    }
  }

  openInTerminal(dirPath: string): boolean {
    let targetDir = path.resolve(dirPath);
    try {
      if (fs.existsSync(targetDir) && !fs.statSync(targetDir).isDirectory()) {
        targetDir = path.dirname(targetDir);
      }
    } catch {
      targetDir = os.homedir();
    }

    try {
      // Try Windows Terminal (`wt.exe`) first; if it emits error, fall back to PowerShell
      const wt = spawn('wt.exe', ['-d', targetDir], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      wt.on('error', () => {
        const escaped = targetDir.replace(/'/g, "''");
        const ps = spawn(
          'powershell.exe',
          ['-NoExit', '-Command', `Set-Location -LiteralPath '${escaped}'`],
          {
            detached: true,
            stdio: 'ignore',
            windowsHide: false,
          }
        );
        ps.unref();
      });
      wt.unref();
      return true;
    } catch {
      try {
        const escaped = targetDir.replace(/'/g, "''");
        const ps = spawn(
          'powershell.exe',
          ['-NoExit', '-Command', `Set-Location -LiteralPath '${escaped}'`],
          {
            detached: true,
            stdio: 'ignore',
            windowsHide: false,
          }
        );
        ps.unref();
        return true;
      } catch {
        return false;
      }
    }
  }

  async getDrives(): Promise<FsQuickLocation[]> {
    if (process.platform !== 'win32') {
      return [{ id: 'drive-root', name: 'Root (/)', path: '/' }];
    }

    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    const results = await Promise.all(
      letters.map(async (letter): Promise<FsQuickLocation | null> => {
        const drivePath = `${letter}:\\`;
        try {
          await fsp.access(drivePath);
          return {
            id: `drive-${letter}`,
            name: `Local Disk (${letter}:)`,
            path: drivePath,
          };
        } catch {
          return null;
        }
      })
    );

    return results.filter((item): item is FsQuickLocation => item !== null);
  }

  getKnownFolders(): FsQuickLocation[] {
    const home = os.homedir();
    const pictures = path.join(home, 'Pictures');
    const candidates: FsQuickLocation[] = [
      { id: 'desktop', name: 'Desktop', path: path.join(home, 'Desktop') },
      { id: 'documents', name: 'Documents', path: path.join(home, 'Documents') },
      { id: 'downloads', name: 'Downloads', path: path.join(home, 'Downloads') },
      { id: 'pictures', name: 'Pictures', path: pictures },
      {
        id: 'screenshots',
        name: 'Screenshots',
        path: path.join(pictures, 'Screenshots'),
      },
      { id: 'music', name: 'Music', path: path.join(home, 'Music') },
      { id: 'videos', name: 'Videos', path: path.join(home, 'Videos') },
      { id: 'home', name: 'Home', path: home },
    ];

    return candidates.filter((loc) => fs.existsSync(loc.path));
  }

  async getLocations(): Promise<FsQuickLocation[]> {
    const known = this.getKnownFolders();
    const drives = await this.getDrives();
    return [...known, ...drives];
  }

  async readFileAsDataUrl(
    filePath: string,
    maxBytes = 25 * 1024 * 1024
  ): Promise<string> {
    const resolved = path.resolve(filePath);
    const stats = await fsp.stat(resolved);
    if (stats.size > maxBytes) {
      throw new Error(
        `File exceeds preview limit (${stats.size} > ${maxBytes} bytes): ${resolved}`
      );
    }
    const buf = await fsp.readFile(resolved);
    const mime = this.getMimeType(resolved);
    return `data:${mime};base64,${buf.toString('base64')}`;
  }

  async listRecentWatched(
    folder?: WatchedFolderKind,
    limit = 20
  ): Promise<FsEntry[]> {
    const home = os.homedir();
    const folderMap: Record<WatchedFolderKind, string> = {
      downloads: path.join(home, 'Downloads'),
      screenshots: path.join(home, 'Pictures', 'Screenshots'),
      desktop: path.join(home, 'Desktop'),
    };

    const targets = folder
      ? [folderMap[folder]]
      : [folderMap.downloads, folderMap.screenshots, folderMap.desktop];

    const collected: FsEntry[] = [];
    for (const dir of targets) {
      if (!fs.existsSync(dir)) continue;
      try {
        const items = await this.listDir(dir, { showHidden: false });
        for (const item of items) {
          if (item.kind === 'file') {
            collected.push(item);
          }
        }
      } catch {
        // Ignore unreadable folder
      }
    }

    collected.sort((a, b) => b.modifiedAt - a.modifiedAt);
    return collected.slice(0, Math.max(1, limit));
  }

  startNativeDrag(webContents: WebContents, filePaths: string | string[]): boolean {
    const electronMod = loadElectronOptional();
    if (!electronMod || !webContents || webContents.isDestroyed()) {
      return false;
    }

    const list = (Array.isArray(filePaths) ? filePaths : [filePaths])
      .map((p) => path.resolve(p))
      .filter((p) => fs.existsSync(p));

    if (list.length === 0) {
      return false;
    }

    const iconPng = createGlassIconPng(32);
    const icon = electronMod.nativeImage.createFromBuffer(iconPng);

    if (list.length === 1) {
      webContents.startDrag({
        file: list[0],
        icon,
      });
    } else {
      webContents.startDrag({
        file: list[0],
        files: list,
        icon,
      });
    }
    return true;
  }
}
