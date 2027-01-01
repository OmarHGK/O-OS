import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FsService } from '../src/main/fs-service';

describe('FsService (real filesystem operations)', () => {
  let tmpDir: string;
  let svc: FsService;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oos-fs-test-'));
    svc = new FsService();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates directories, writes/reads bounded text, and stats files', async () => {
    const sub = await svc.createDir(tmpDir, 'docs');
    expect(sub.kind).toBe('directory');
    expect(sub.name).toBe('docs');

    const filePath = path.join(sub.path, 'readme.md');
    const written = await svc.writeText(filePath, 'Hello Glass Obsidian World');
    expect(written.kind).toBe('file');
    expect(written.extension).toBe('.md');
    expect(written.sizeBytes).toBe(26);

    const full = await svc.readText(filePath);
    expect(full).toBe('Hello Glass Obsidian World');

    const bounded = await svc.readText(filePath, 5);
    expect(bounded).toBe('Hello');

    const statEntry = await svc.stat(filePath);
    expect(statEntry?.name).toBe('readme.md');
    expect(await svc.stat(path.join(tmpDir, 'missing.txt'))).toBeNull();
  });

  it('lists directories sorted folders-first and respects showHidden filter', async () => {
    await svc.createDir(tmpDir, 'zeta-folder');
    await svc.createDir(tmpDir, 'alpha-folder');
    await svc.writeText(path.join(tmpDir, 'beta.txt'), 'b');
    await svc.writeText(path.join(tmpDir, '.secret'), 'hidden');

    const visible = await svc.listDir(tmpDir, { showHidden: false });
    expect(visible.map((e) => e.name)).toEqual([
      'alpha-folder',
      'zeta-folder',
      'beta.txt',
    ]);

    const withHidden = await svc.listDir(tmpDir, { showHidden: true });
    expect(withHidden.map((e) => e.name)).toContain('.secret');
    expect(withHidden.find((e) => e.name === '.secret')?.isHidden).toBe(true);
  });

  it('renames, copies recursively, and moves files & folders cleanly', async () => {
    const srcDir = await svc.createDir(tmpDir, 'project');
    const nestedFile = path.join(srcDir.path, 'notes.txt');
    await svc.writeText(nestedFile, 'v1 content');

    const renamed = await svc.rename(nestedFile, 'plan.txt');
    expect(renamed.name).toBe('plan.txt');
    expect(fs.existsSync(nestedFile)).toBe(false);
    expect(fs.existsSync(renamed.path)).toBe(true);

    const destDir = await svc.createDir(tmpDir, 'archive');
    const copied = await svc.copy([srcDir.path], destDir.path);
    expect(copied).toHaveLength(1);
    expect(copied[0].kind).toBe('directory');
    expect(
      await svc.readText(path.join(copied[0].path, 'plan.txt'))
    ).toBe('v1 content');

    // Copying again resolves conflict without overwriting
    const copiedAgain = await svc.copy([srcDir.path], destDir.path);
    expect(copiedAgain[0].name).toBe('project (1)');

    // Move standalone file
    const loose = path.join(tmpDir, 'move-me.json');
    await svc.writeText(loose, '{"ok":true}');
    const moved = await svc.move([loose], destDir.path);
    expect(moved).toHaveLength(1);
    expect(fs.existsSync(loose)).toBe(false);
    expect(await svc.readText(moved[0].path)).toBe('{"ok":true}');
  });

  it('encodes files as data URLs with accurate MIME types', async () => {
    const pngPath = path.join(tmpDir, 'pixel.png');
    const sampleBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    fs.writeFileSync(pngPath, sampleBytes);

    const dataUrl = await svc.readFileAsDataUrl(pngPath);
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    const decoded = Buffer.from(dataUrl.split(',')[1], 'base64');
    expect(decoded.equals(sampleBytes)).toBe(true);

    await expect(svc.readFileAsDataUrl(pngPath, 4)).rejects.toThrow(
      /exceeds preview limit/i
    );
  });

  it('enumerates drives and known folders without throwing', async () => {
    const drives = await svc.getDrives();
    expect(drives.length).toBeGreaterThan(0);
    const known = svc.getKnownFolders();
    expect(known.some((k) => k.id === 'home')).toBe(true);
    expect(svc.getMimeType('clip.mp4')).toBe('video/mp4');
    expect(svc.getMimeType('doc.pdf')).toBe('application/pdf');
  });
});
