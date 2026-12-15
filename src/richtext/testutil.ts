import type { RichDoc } from './model';

/** Compact representation for assertions: "H[2:sub]SO[4:sub]" */
export function show(doc: RichDoc): string[] {
  return doc.paragraphs.map((p) =>
    p.runs
      .map((r) => {
        const flags = [
          r.marks.va,
          r.marks.b && 'b',
          r.marks.i && 'i',
          r.marks.u && 'u',
          r.marks.s && 's',
          r.marks.code && 'code',
          r.marks.color && `color=${r.marks.color}`,
          r.marks.size && `size=${r.marks.size}`,
        ].filter(Boolean);
        return flags.length ? `[${r.text}:${flags.join(',')}]` : r.text;
      })
      .join(''),
  );
}
