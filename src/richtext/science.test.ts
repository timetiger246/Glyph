import { describe, expect, it } from 'vitest';
import { docFromText } from './model';
import { formatScience, latexToDoc } from './science';
import { show } from './testutil';

const fmt = (s: string) => show(formatScience(docFromText(s)))[0];

describe('format science', () => {
  it('formats chemical formulas', () => {
    expect(fmt('H2SO4')).toBe('H[2:sub]SO[4:sub]');
    expect(fmt('Ca(OH)2')).toBe('Ca(OH)[2:sub]');
    expect(fmt('2H2 + O2 -> 2H2O')).toBe('2H[2:sub] + O[2:sub] → 2H[2:sub]O');
    expect(fmt('CuSO4·5H2O')).toBe('CuSO[4:sub]·5H[2:sub]O');
  });

  it('formats ionic charges', () => {
    expect(fmt('Ca2+')).toBe('Ca[2+:sup]');
    expect(fmt('SO42-')).toBe('SO[4:sub][2−:sup]');
    expect(fmt('NH4+')).toBe('NH[4:sub][+:sup]');
    expect(fmt('OH-')).toBe('OH[−:sup]');
    expect(fmt('Cr2O72-')).toBe('Cr[2:sub]O[7:sub][2−:sup]');
  });

  it('formats ^ and _ notation', () => {
    expect(fmt('x^2 + y^2 = z^2')).toBe('x[2:sup] + y[2:sup] = z[2:sup]');
    expect(fmt('10^-3')).toBe('10[−3:sup]');
    expect(fmt('x_{n+1} = x_n^2')).toBe('x[n+1:sub] = x[n:sub][2:sup]');
    expect(fmt('SO4^2-')).toBe('SO[4:sub][2−:sup]');
  });

  it('leaves ordinary words and numbers alone', () => {
    expect(fmt('I have A4 paper, B12 and 42 apples in 2024.')).toBe('I have A4 paper, B12 and 42 apples in 2024.');
    expect(fmt('Room CO2 levels')).toBe('Room CO[2:sub] levels');
  });

  it('converts LaTeX snippets', () => {
    expect(show(latexToDoc('{\\displaystyle E=\\frac{hc}{\\lambda }}'))).toEqual(['E={hc|λ}']);
    expect(show(latexToDoc('\\ce{SO4^2-}'))).toEqual(['SO[4:sub][2−:sup]']);
    expect(show(latexToDoc('a_{1}^{2}'))).toEqual(['a[1:sub][2:sup]']);
  });
});
