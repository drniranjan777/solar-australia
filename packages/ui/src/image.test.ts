import { afterEach, describe, expect, it, vi } from 'vitest';
import { compressImage } from './image';

const file = (bytes: number, name: string, type: string) => new File([new Uint8Array(bytes)], name, { type });

function browser(width: number, height: number, resultBytes: number) {
  const drawn: number[][] = [];
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width, height, close: () => undefined })));
  const ctx = { fillRect: () => undefined, drawImage: (_i: unknown, ...a: number[]) => drawn.push(a) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type) => done(new Blob([new Uint8Array(resultBytes)], { type })));
  return drawn;
}

describe('compressImage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends a large photo as a smaller JPEG', async () => {
    const drawn = browser(4000, 3000, 300_000);
    const out = await compressImage(file(5_000_000, 'site plan.v2.png', 'image/png'));
    expect(out).toMatchObject({ name: 'site plan.v2.jpg', type: 'image/jpeg', size: 300_000 });
    expect(drawn).toEqual([[0, 0, 2560, 1920]]);
  });

  it('leaves PDFs, small images and images that would grow alone', async () => {
    browser(1000, 800, 900_000);
    for (const f of [file(5_000_000, 'a.pdf', 'application/pdf'), file(100_000, 'a.jpg', 'image/jpeg'), file(800_000, 'b.jpg', 'image/jpeg')]) {
      expect(await compressImage(f)).toBe(f);
    }
  });

  it('sends the original when the browser cannot read the image', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => Promise.reject(new Error('bad image'))));
    const f = file(800_000, 'b.jpg', 'image/jpeg');
    expect(await compressImage(f)).toBe(f);
  });
});
