import zlib from 'node:zlib';
import { Menu, Tray, nativeImage } from 'electron';

export interface OosTrayCallbacks {
  onOpenFinder: () => void;
  onOpenActivitySettings: () => void;
  onOpenNotes: () => void;
  onOpenCalculator: () => void;
  onToggleUtilityWing: () => void;
  onToggleControlCenter: () => void;
  onToggleWindowsTaskbar: () => void;
  isTaskbarHidden: () => boolean;
  onEmergencyRestore: () => void;
  onQuit: () => void;
}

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

/**
 * Generates a crisp 16x16 monochrome O-OS ring PNG programmatically (zero file asset dependency).
 */
function createTrayIconPng(size = 16): Buffer {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const center = (size - 1) / 2;
  const outerR = size * 0.44;
  const innerR = size * 0.23;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const dist = Math.hypot(x - center, y - center);

      let alpha = 0;
      if (dist <= outerR + 0.6 && dist >= innerR - 0.6) {
        const outerEdge = Math.max(0, Math.min(1, outerR + 0.6 - dist));
        const innerEdge = Math.max(0, Math.min(1, dist - (innerR - 0.6)));
        alpha = Math.round(Math.min(outerEdge, innerEdge) * 245);
      } else if (dist <= 1.55) {
        // Subtle center dot for O-OS mark
        alpha = Math.round(Math.max(0, Math.min(1, 1.55 - dist)) * 185);
      }

      raw[px] = 244;
      raw[px + 1] = 247;
      raw[px + 2] = 252;
      raw[px + 3] = alpha;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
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

export class OosTray {
  private tray: Tray | null = null;
  private readonly callbacks: OosTrayCallbacks;

  constructor(callbacks: OosTrayCallbacks) {
    this.callbacks = callbacks;
  }

  init(): void {
    if (this.tray) return;

    const icon = nativeImage.createFromBuffer(createTrayIconPng(16));
    this.tray = new Tray(icon);
    this.tray.setToolTip('O-OS — Glass Obsidian Shell');
    this.tray.on('click', () => {
      this.callbacks.onToggleControlCenter();
    });
    this.refreshMenu();
  }

  refreshMenu(): void {
    if (!this.tray) return;

    const taskbarHidden = this.callbacks.isTaskbarHidden();
    const menu = Menu.buildFromTemplate([
      {
        label: 'Open Finder',
        click: () => this.callbacks.onOpenFinder(),
      },
      {
        label: 'Open Activity & Settings',
        click: () => this.callbacks.onOpenActivitySettings(),
      },
      {
        label: 'Open Notes',
        click: () => this.callbacks.onOpenNotes(),
      },
      {
        label: 'Open Calculator',
        click: () => this.callbacks.onOpenCalculator(),
      },
      { type: 'separator' },
      {
        label: 'Toggle Utility Wing',
        click: () => this.callbacks.onToggleUtilityWing(),
      },
      {
        label: 'Toggle Windows Taskbar',
        type: 'checkbox',
        checked: !taskbarHidden,
        click: () => this.callbacks.onToggleWindowsTaskbar(),
      },
      { type: 'separator' },
      {
        label: 'Emergency Restore Taskbar & WorkArea',
        click: () => this.callbacks.onEmergencyRestore(),
      },
      { type: 'separator' },
      {
        label: 'Quit O-OS',
        click: () => this.callbacks.onQuit(),
      },
    ]);

    this.tray.setContextMenu(menu);
  }

  destroy(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}
