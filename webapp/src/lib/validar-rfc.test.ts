import { esRfcValido } from './validar-rfc';

describe('esRfcValido', () => {
  it.each([
    // Persona moral (12) y física (13), homoclave alfanumérica.
    'AAA010101AAA',
    'GODE561231GR8',
    'XAXX010101000',
    'Ñ&Ñ010101AB1',
  ])('acepta %s', (rfc) => {
    expect(esRfcValido(rfc)).toBe(true);
  });

  it('acepta con whitespace y minúsculas (normaliza)', () => {
    expect(esRfcValido('  aaa010101aaa  ')).toBe(true);
  });

  it.each([
    '',          // vacío
    'AAA',       // muy corto
    'ABC010101', // falta homoclave
    'ABC010101AAAA', // 13 caracteres: homoclave de 4 en persona moral
    'AAA01010AAA',   // fecha con 5 dígitos
    'AAAAA010101AAA', // 5 letras iniciales (ni 3 ni 4)
    'ABC01X101AAA',   // dígitos con letra en la fecha
    'ABCDEFGHIJKLM',  // sin dígitos ni estructura
  ])('rechaza %j', (rfc) => {
    expect(esRfcValido(rfc)).toBe(false);
  });
});
