import { describe, expect, it } from 'vitest';
import { fitImageSize } from '../core/elements';
import { imageBlobsFromClipboard } from './appClipboard';

describe('image paste helpers', () => {
  it('fits large images inside the viewport without enlarging small ones', () => {
    expect(fitImageSize(4000, 2000, 800, 600)).toEqual({ width: 800, height: 400 });
    expect(fitImageSize(2000, 4000, 800, 600)).toEqual({ width: 300, height: 600 });
    expect(fitImageSize(300, 200, 800, 600)).toEqual({ width: 300, height: 200 });
  });

  it('reads image files from clipboard items, falling back to files', () => {
    const png = new File(['x'], 'shot.png', { type: 'image/png' });
    const txt = new File(['hi'], 'note.txt', { type: 'text/plain' });
    const fromItems = imageBlobsFromClipboard({
      items: [
        { kind: 'string', type: 'text/plain', getAsFile: () => null },
        { kind: 'file', type: 'image/png', getAsFile: () => png },
        { kind: 'file', type: 'image/svg+xml', getAsFile: () => txt },
      ],
      files: [],
    } as unknown as DataTransfer);
    expect(fromItems).toEqual([png]);
    const fromFiles = imageBlobsFromClipboard({
      items: [],
      files: [txt, png],
    } as unknown as DataTransfer);
    expect(fromFiles).toEqual([png]);
  });
});
